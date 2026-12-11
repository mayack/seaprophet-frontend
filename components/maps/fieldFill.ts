import type mapboxgl from 'mapbox-gl'
import type { ParticleField } from './particleEngine'
import { seaPolygons, type TileFeature } from './waterBodies'
import { BASEMAP_LABEL_LAYERS, copyLabelLayer } from './basemapLabels'
import {
  blendValues,
  buildLut,
  colourValues,
  crossFadeOpacities,
  latFromMercatorY,
  mercatorY,
  type Extent,
  type FillStop,
  type FillValues,
} from './fillGrid'
import { FillSampler } from './fillSampler'

export type { FillStop }

/**
 * A colour fill under a layer's particles, painted inside the map (below
 * the labels) rather than on the particle canvas: swell height colours the
 * water, the way Windy's waves layer does, and the crests drift over it.
 *
 * Each render samples the field over the visible area (plus a margin) into a
 * small image, already in Web Mercator so it lines up with the map. Where
 * the sea is comes from Mapbox Streets' water shapes (the data the basemap
 * draws its water from, loaded into a hidden layer of ours and read with
 * querySourceFeatures), so the fill meets the coastline the map draws at
 * every zoom, the way Windy's does: the water shapes are drawn as a mask
 * the colour is cut to (the usual way to keep a weather layer on the sea).
 * Lakes and reservoirs are left out (see waterBodies); rivers and
 * estuaries joined to the sea stay. The
 * coarse land mask stands in where the water tiles aren't loaded (the
 * margin outside the view, the moment before they arrive). Colour is worked
 * out on a coarse grid (about as fine as the 0.25° data), in a worker
 * (fillGrid.ts, fillSampler.ts); the mask is drawn at about screen
 * resolution, anti-aliased, so the coastline stays crisp.
 * Mapbox carries the image through pans and zooms; it's re-rendered when the
 * camera settles, and again once the map's tiles for the new view arrive.
 *
 * Two canvas-backed layers take turns: the new picture goes into the hidden
 * one, then the two cross-fade with the cover held constant
 * (crossFadeOpacities), so neither a new frame nor a re-render flashes.
 */

export interface FieldFillStyle {
  colorStops: FillStop[]
  /** Layer opacity, 0..1. */
  opacity: number
  /**
   * Cut the colour to the sea (swell). False paints land and sea alike, the
   * way Windy's wind layer does, and skips the coastline work. Default true.
   */
  clipToWater?: boolean
  /**
   * Mapbox Standard slot to draw in. 'bottom' (default) sits under roads;
   * 'middle' covers them too, as Windy's wind layer hides the road web.
   */
  slot?: 'bottom' | 'middle'
  /**
   * Trace the coast (and lakes) over the fill in this colour, as Windy
   * does: a fill that covers land and sea alike would otherwise hide where
   * one meets the other.
   */
  coastline?: { color: string; width: number }
  /**
   * Draw the place names ourselves while the fill shows, in these colours,
   * with the basemap's own hidden. Mapbox Standard picks the halo from
   * the text colour (a white or mid-grey outline in daylight), which looked
   * embossed over a colour fill; Windy uses white names with a faint dark
   * shadow. Hiding the basemap's place labels hides its sea and ocean
   * names too, which say nothing over a sea that's coloured by the
   * forecast. `dark`, if given, replaces the colours on the dark map (see
   * setDark). Omitted: the basemap's labels as they are.
   */
  placeLabels?: LabelColors & { dark?: LabelColors }
}

interface LabelColors {
  color: string
  haloColor: string
  haloBlur: number
}

const LAYER_IDS = ['field-fill-0', 'field-fill-1'] as const
// Our own copy of Mapbox Streets' water shapes, read for the coastline. The
// basemap's sources sit inside Standard's import, out of reach of
// querySourceFeatures, so we load the same tileset ourselves. Its layer draws
// nothing (opacity 0) but must stay visible, or Mapbox never loads its tiles.
const WATER_SOURCE = 'field-fill-water'
const WATER_LAYER = 'field-fill-water'
const WATER_SOURCE_LAYER = 'water'
// The coastline traced over the fill (FieldFillStyle.coastline).
const COAST_LAYER = 'field-fill-coast'
// Our own place names (FieldFillStyle.placeLabels), over the fill.
const LABEL_LAYERS = [
  'field-fill-label-country',
  'field-fill-label-major',
  'field-fill-label-minor',
] as const
const LABEL_SLOT = 'top'
// Mapbox Standard's slot above land and water but below roads and labels,
// unless the style asks for another (FieldFillStyle.slot).
const FILL_SLOT = 'bottom'
// The image Mapbox shows: about one pixel per CSS px, for a crisp coast.
// Only the coastline is drawn at this size; colour is scaled up from the
// coarse grid.
const FINE_MAX_PIXELS = 3_000_000
const FINE_MAX_SIDE = 4096
// Extra area rendered around the view, as a fraction of its size per side,
// so a short pan doesn't reveal the image's edge before the re-render.
const MARGIN = 0.25
// Below this zoom the view spans most of the world: render all of it.
const WORLD_ZOOM = 2.5
const MAX_MERCATOR_LAT = 85.0511
const SETTLE_FADE_MS = 250
// Give up waiting for Mapbox to load an image after this long and swap anyway.
const LOAD_TIMEOUT_MS = 1500
// Shorter changes cross-fade; longer ones morph the colours (see morph).
const MORPH_MIN_MS = 200
const MORPH_STEP_FRAMES = 2
// Longest wait for the map to draw a new fill picture before fading it in.
const RENDER_TIMEOUT_MS = 300
/** A pixel rectangle; x1 and y1 are exclusive. */
interface PixelBox {
  x0: number
  x1: number
  y0: number
  y1: number
}

/** A 0/1 mask as an image: white where 1, clear where 0. */
function maskImage(mask: Uint8Array, w: number, h: number): ImageData {
  const image = new ImageData(w, h)
  const data = image.data
  for (let k = 0; k < mask.length; k++) {
    if (!mask[k]) continue
    data[k * 4] = 255
    data[k * 4 + 1] = 255
    data[k * 4 + 2] = 255
    data[k * 4 + 3] = 255
  }
  return image
}

/**
 * Fill water polygons over `ext` into a w × h context, in white,
 * anti-aliased along the coast.
 */
function traceWater(
  ctx: CanvasRenderingContext2D,
  polygons: GeoJSON.Position[][][],
  ext: Extent,
  w: number,
  h: number
): void {
  ctx.fillStyle = '#fff'
  const span = ext.east - ext.west
  const ySpan = ext.ySouth - ext.yNorth
  const mid = ext.west + span / 2
  const drawPolygon = (rings: GeoJSON.Position[][]): void => {
    if (!rings.length || !rings[0].length) return
    // Shift the whole polygon by whole turns to sit nearest the extent, so
    // shapes across the antimeridian land on the right side.
    const shift = Math.round((mid - rings[0][0][0]) / 360) * 360
    ctx.beginPath()
    for (const ring of rings) {
      ring.forEach(([lon, lat], k) => {
        const x = ((lon + shift - ext.west) / span) * w
        const y = ((mercatorY(lat) - ext.yNorth) / ySpan) * h
        if (k === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      ctx.closePath()
    }
    // Even-odd per polygon, so islands (holes) stay land.
    ctx.fill('evenodd')
  }
  polygons.forEach(drawPolygon)
}

/** Where the last painted image shows sea, so particles can follow it. */
interface PaintedAlpha {
  ext: Extent
  w: number
  h: number
  alpha: Uint8Array
}

export class FieldFill {
  private map: mapboxgl.Map
  private field: ParticleField
  private style: FieldFillStyle
  private sampler: FillSampler
  private lut: Float32Array
  // What's on screen: the values painted, where, and the frame they are
  // (null part-way through a morph between two).
  private shown: {
    ext: Extent
    zoom: number
    grid: FillValues
    frame: Uint8Array | null
  } | null = null
  private canvas = document.createElement('canvas')
  private frame: Uint8Array | null = null
  private painted: PaintedAlpha | null = null
  // Which layer is showing, and each layer's current blob URL.
  private front = 0
  // What each layer shows: a copy of `canvas`, kept still while it's seen.
  private slotCanvases = [
    document.createElement('canvas'),
    document.createElement('canvas'),
  ]
  private added = [false, false]
  // Slots in the order their layers were added: later ones draw on top.
  private stack: number[] = []
  // The cross-fade in progress; finish() jumps it to its end.
  private fade: { raf: number; finish: () => void } | null = null
  // Renders run one at a time; a request during one runs once it finishes.
  private busy = false
  private dirty = false
  private nextFadeMs = 0
  private destroyed = false
  // Full-size water mask, and a coarse-grid canvas for scaling.
  private maskCanvas = document.createElement('canvas')
  private scratchCanvas = document.createElement('canvas')
  // Water tiles arrived since the last render, so the coast it drew may be
  // missing pieces; re-render once the map goes idle.
  private waterTilesChanged = false
  // Which map theme is showing, for placeLabels' colours.
  private dark = false
  // Whether the basemap showed its own place labels before we hid them.
  private savedLabels: { importId: string; value: unknown } | null = null
  private moveEndHandler = (): void => this.request(SETTLE_FADE_MS)
  private styleLoadHandler = (): void => {
    // A style swap (theme change) drops our sources and layers, and brings
    // its own label colours.
    this.cancelFade()
    this.shown = null
    this.added = [false, false]
    this.stack = []
    this.front = 0
    this.savedLabels = null
    this.hideBasemapLabels()
    this.request(0)
  }
  private sourceDataHandler = (e: mapboxgl.MapSourceDataEvent): void => {
    if (e.sourceId === WATER_SOURCE && e.tile) {
      this.waterTilesChanged = true
    }
  }
  private idleHandler = (): void => {
    if (!this.waterTilesChanged) return
    this.waterTilesChanged = false
    this.request(SETTLE_FADE_MS)
  }

  constructor(map: mapboxgl.Map, field: ParticleField, style: FieldFillStyle) {
    this.map = map
    this.field = field
    this.style = style
    this.sampler = new FillSampler(field)
    this.lut = buildLut(style.colorStops)
    map.on('moveend', this.moveEndHandler)
    map.on('style.load', this.styleLoadHandler)
    map.on('sourcedata', this.sourceDataHandler)
    map.on('idle', this.idleHandler)
    this.hideBasemapLabels()
  }

  /**
   * The map's style, or null while one is loading: getStyle throws then
   * ("Style is not done loading"), e.g. when turning wind on swaps to the
   * dark map just as the fill is created. style.load catches up after.
   */
  private style_(): mapboxgl.StyleSpecification | null {
    try {
      return this.map.getStyle() ?? null
    } catch {
      return null
    }
  }

  /** The Standard basemap's import id, if the style imports one. */
  private basemapImport(): string | null {
    return this.style_()?.imports?.[0]?.id ?? null
  }

  /** The map theme changed: recolour our place labels to match it. */
  setDark(dark: boolean): void {
    if (dark === this.dark) return
    this.dark = dark
    const paint = this.labelPaint()
    if (!paint) return
    for (const id of LABEL_LAYERS) {
      if (!this.map.getLayer(id)) continue
      for (const [key, value] of Object.entries(paint)) {
        this.map.setPaintProperty(id, key as 'text-color', value as string)
      }
    }
  }

  /** Paint for our place labels in the current theme, if we draw them. */
  private labelPaint(): mapboxgl.SymbolLayerSpecification['paint'] | null {
    const labels = this.style.placeLabels
    if (!labels) return null
    const colors = (this.dark && labels.dark) || labels
    return {
      'text-color': colors.color,
      'text-halo-color': colors.haloColor,
      'text-halo-width': 1,
      'text-halo-blur': colors.haloBlur,
      'text-emissive-strength': 1,
    }
  }

  /** Show a frame, cross-fading from the current one over `fadeMs`. */
  setFrame(frame: Uint8Array, fadeMs = 0): void {
    this.frame = frame
    this.request(fadeMs)
  }

  /**
   * The fill's own opacity at a point, 0..1 (before the layer's overall
   * opacity): 0 on land and inland water, 1 on the sea. Null
   * outside the last painted area, before the first paint, or when the fill
   * isn't cut to the sea.
   */
  opacityAt(lon: number, lat: number): number | null {
    const p = this.painted
    if (!p) return null
    const span = p.ext.east - p.ext.west
    const dx = (((lon - p.ext.west) % 360) + 360) % 360
    if (dx >= span) return null
    const y = mercatorY(lat)
    if (y < p.ext.yNorth || y >= p.ext.ySouth) return null
    const i = Math.min(p.w - 1, Math.floor((dx / span) * p.w))
    const j = Math.min(
      p.h - 1,
      Math.floor(((y - p.ext.yNorth) / (p.ext.ySouth - p.ext.yNorth)) * p.h)
    )
    return p.alpha[j * p.w + i] / 255
  }

  /** Hide the basemap's place labels for our own (placeLabels). */
  private hideBasemapLabels(): void {
    const importId = this.basemapImport()
    if (!this.style.placeLabels || !importId || this.savedLabels) return
    try {
      const value = this.map.getConfigProperty(importId, 'showPlaceLabels')
      this.map.setConfigProperty(importId, 'showPlaceLabels', false)
      this.savedLabels = { importId, value }
      this.ensureWater()
    } catch {
      // Style mid-load; style.load tries again.
    }
  }

  private restoreBasemapLabels(): void {
    const saved = this.savedLabels
    this.savedLabels = null
    if (!saved) return
    try {
      this.map.setConfigProperty(
        saved.importId,
        'showPlaceLabels',
        (saved.value as boolean | null) ?? true
      )
    } catch {
      // The map itself is being torn down.
    }
  }

  /**
   * Our place names: Mapbox Standard's country and settlement label layers,
   * copied from the basemap as it is loaded (basemapLabels.ts), painted as
   * placeLabels says.
   */
  private addLabelLayers(): void {
    const paint = this.labelPaint()
    const importId = this.basemapImport()
    if (!paint || !importId || !this.usesSlots()) return
    const basemap = this.style_()?.imports?.find((i) => i.id === importId)?.data
    if (!basemap) return
    const schema = basemap.schema ?? {}
    // The basemap's current setting, else its default.
    const lookup = (key: string): unknown => {
      try {
        const value = this.map.getConfigProperty(importId, key)
        if (value !== null && value !== undefined) return value
      } catch {
        // Fall through to the default.
      }
      return schema[key]?.default ?? null
    }
    BASEMAP_LABEL_LAYERS.forEach((from, i) => {
      const id = LABEL_LAYERS[i]
      if (this.map.getLayer(id)) return
      const layer = copyLabelLayer(
        basemap,
        from,
        id,
        WATER_SOURCE,
        paint,
        lookup
      )
      if (layer) this.map.addLayer({ ...layer, slot: LABEL_SLOT })
    })
  }

  destroy(): void {
    this.destroyed = true
    this.cancelFade()
    this.sampler.destroy()
    this.map.off('moveend', this.moveEndHandler)
    this.map.off('style.load', this.styleLoadHandler)
    this.map.off('sourcedata', this.sourceDataHandler)
    this.map.off('idle', this.idleHandler)
    this.restoreBasemapLabels()
    try {
      for (const id of [
        ...LAYER_IDS,
        WATER_LAYER,
        COAST_LAYER,
        ...LABEL_LAYERS,
      ]) {
        if (this.map.getLayer(id)) this.map.removeLayer(id)
      }
      for (const id of [...LAYER_IDS, WATER_SOURCE]) {
        if (this.map.getSource(id)) this.map.removeSource(id)
      }
    } catch {
      // The map itself is being torn down.
    }
  }

  /** Standard-based styles place layers by slot rather than by layer id. */
  private usesSlots(): boolean {
    return !!this.style_()?.imports?.length
  }

  /**
   * Add our water source and its invisible layer if the style lacks them
   * (first use, or after a style swap). False while they can't be added yet.
   */
  private ensureWater(): boolean {
    try {
      if (!this.map.getSource(WATER_SOURCE)) {
        this.map.addSource(WATER_SOURCE, {
          type: 'vector',
          url: 'mapbox://mapbox.mapbox-streets-v8',
        })
      }
      if (!this.map.getLayer(WATER_LAYER)) {
        this.map.addLayer(
          {
            id: WATER_LAYER,
            type: 'fill',
            source: WATER_SOURCE,
            'source-layer': WATER_SOURCE_LAYER,
            paint: { 'fill-opacity': 0 },
            ...(this.usesSlots() ? { slot: FILL_SLOT } : {}),
          },
          this.usesSlots() ? undefined : this.firstSymbolLayer()
        )
      }
      const coast = this.style.coastline
      if (coast && !this.map.getLayer(COAST_LAYER)) {
        this.map.addLayer(
          {
            id: COAST_LAYER,
            type: 'line',
            source: WATER_SOURCE,
            'source-layer': WATER_SOURCE_LAYER,
            paint: {
              'line-color': coast.color,
              'line-width': coast.width,
              'line-emissive-strength': 1,
            },
            ...(this.usesSlots() ? { slot: this.fillSlot } : {}),
          },
          this.usesSlots() ? undefined : this.firstSymbolLayer()
        )
      }
      this.addLabelLayers()
      return true
    } catch {
      // The style is mid-load; the next render tries again.
      return false
    }
  }

  /**
   * Resolves once the water tiles for the current view have loaded (or after
   * a timeout, when the land mask stands in until they arrive).
   */
  private waterLoaded(): Promise<void> {
    if (!this.ensureWater()) {
      return Promise.resolve()
    }
    // isSourceLoaded throws for a missing source (a theme swap drops it).
    const loaded = (): boolean =>
      !this.map.getSource(WATER_SOURCE) || this.map.isSourceLoaded(WATER_SOURCE)
    if (loaded()) return Promise.resolve()
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer)
        this.map.off('sourcedata', onData)
        resolve()
      }
      // Only tile events count: the source reports "loaded" once its TileJSON
      // arrives, before it has asked for a single tile.
      const onData = (e: mapboxgl.MapSourceDataEvent): void => {
        if (e.sourceId === WATER_SOURCE && e.tile && loaded()) done()
      }
      const timer = setTimeout(done, LOAD_TIMEOUT_MS)
      this.map.on('sourcedata', onData)
    })
  }

  /**
   * The map's water shapes from its loaded tiles. Null until the water tiles
   * for the view have loaded.
   */
  private waterFeatures(): TileFeature[] | null {
    if (!this.ensureWater()) return null
    try {
      const features = this.map.querySourceFeatures(WATER_SOURCE, {
        sourceLayer: WATER_SOURCE_LAYER,
      })
      return features.length ? features : null
    } catch {
      return null
    }
  }

  private request(fadeMs: number): void {
    this.nextFadeMs = fadeMs
    if (this.busy) {
      this.dirty = true
      return
    }
    void this.run()
  }

  private async run(): Promise<void> {
    this.busy = true
    try {
      do {
        this.dirty = false
        await this.renderOnce(this.nextFadeMs)
      } while (this.dirty && !this.destroyed)
    } finally {
      this.busy = false
    }
  }

  private extent(): Extent {
    const world = {
      west: -180,
      east: 180,
      yNorth: mercatorY(MAX_MERCATOR_LAT),
      ySouth: mercatorY(-MAX_MERCATOR_LAT),
    }
    const bounds = this.viewBounds()
    if (!bounds || this.map.getZoom() < WORLD_ZOOM) return world
    let west = bounds.west
    let east = bounds.east
    const dx = (east - west) * MARGIN
    west -= dx
    east += dx
    if (east - west >= 360) {
      west = -180
      east = 180
    }
    const yN = mercatorY(Math.min(bounds.north, MAX_MERCATOR_LAT))
    const yS = mercatorY(Math.max(bounds.south, -MAX_MERCATOR_LAT))
    const dy = (yS - yN) * MARGIN
    return {
      west,
      east,
      yNorth: Math.max(world.yNorth, yN - dy),
      ySouth: Math.min(world.ySouth, yS + dy),
    }
  }

  /**
   * Build the water mask for `grid` (the coarse grid for `ext`, from the
   * sampler) as seen at `zoom`, which paintColour cuts the colour to.
   */
  private paintMask(grid: FillValues, ext: Extent, zoom: number): void {
    if (!this.clips) {
      this.painted = null
      return
    }
    const { w, h, maskSea } = grid
    // The image Mapbox shows, about one pixel per CSS px, so the coastline
    // is crisp. The canvas does the per-pixel work: colour scaled up
    // smoothly from the coarse grid, cut to the water mask.
    const worldPx = 512 * 2 ** zoom
    const screenW = ((ext.east - ext.west) / 360) * worldPx
    const screenH = (ext.ySouth - ext.yNorth) * worldPx
    const scale = Math.min(
      1,
      Math.sqrt(FINE_MAX_PIXELS / (screenW * screenH)),
      FINE_MAX_SIDE / screenW,
      FINE_MAX_SIDE / screenH
    )
    const fw = Math.max(w, Math.round(screenW * scale))
    const fh = Math.max(h, Math.round(screenH * scale))
    const mask = this.sizedContext(this.maskCanvas, fw, fh)
    const scratch = this.sizedContext(this.scratchCanvas, w, h, true)
    if (!mask || !scratch) return

    // The mask. Everywhere first, the land mask's sea, blended: what shows
    // in the margin outside the view.
    scratch.putImageData(maskImage(maskSea, w, h), 0, 0)
    mask.imageSmoothingEnabled = true
    mask.drawImage(this.scratchCanvas, 0, 0, fw, fh)
    // Inside the view, the map's own water shapes (once loaded), minus
    // lakes and reservoirs.
    this.waterTilesChanged = false
    const features = this.waterFeatures()
    if (features) {
      const box = this.viewBox(ext, fw, fh)
      mask.save()
      mask.beginPath()
      mask.rect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
      mask.clip()
      mask.clearRect(0, 0, fw, fh)
      traceWater(mask, seaPolygons(features, this.field.coverage), ext, fw, fh)
      mask.restore()
    }

    // Particles follow the mask (not the ramp's alpha, so crests stay on
    // calm water the fill leaves clear), kept at the coarse size.
    scratch.clearRect(0, 0, w, h)
    scratch.drawImage(this.maskCanvas, 0, 0, w, h)
    const shrunk = scratch.getImageData(0, 0, w, h).data
    const alpha = new Uint8Array(w * h)
    for (let k = 0; k < alpha.length; k++) alpha[k] = shrunk[k * 4 + 3]
    this.painted = { ext, w, h, alpha }
  }

  /** Colour `values` (the coarse grid) into the canvas, cut to the mask. */
  private paintColour(values: Float32Array, w: number, h: number): void {
    const colour = new ImageData(
      colourValues(
        values,
        this.style.colorStops,
        this.lut
      ) as Uint8ClampedArray<ArrayBuffer>,
      w,
      h
    )
    // Unclipped, there's no coastline to keep crisp: the coarse grid is the
    // image, and Mapbox's linear resampling smooths it on screen.
    if (!this.clips) {
      this.sizedContext(this.canvas, w, h)?.putImageData(colour, 0, 0)
      return
    }
    const { width: fw, height: fh } = this.maskCanvas
    const scratch = this.sizedContext(this.scratchCanvas, w, h, true)
    const out = this.sizedContext(this.canvas, fw, fh)
    if (!scratch || !out) return
    scratch.putImageData(colour, 0, 0)
    out.imageSmoothingEnabled = true
    out.drawImage(this.scratchCanvas, 0, 0, fw, fh)
    out.globalCompositeOperation = 'destination-in'
    out.drawImage(this.maskCanvas, 0, 0)
    out.globalCompositeOperation = 'source-over'
  }

  /** `canvas` resized to w × h (which clears it), with its 2D context. */
  private sizedContext(
    canvas: HTMLCanvasElement,
    w: number,
    h: number,
    willReadFrequently = false
  ): CanvasRenderingContext2D | null {
    canvas.width = w
    canvas.height = h
    return canvas.getContext('2d', { willReadFrequently })
  }

  /** The visible map's pixel box within `ext` rendered at w × h. */
  private viewBox(ext: Extent, w: number, h: number): PixelBox {
    const view = this.viewBounds()
    if (!view) return { x0: 0, x1: -1, y0: 0, y1: -1 }
    const span = ext.east - ext.west
    const ySpan = ext.ySouth - ext.yNorth
    return {
      x0: Math.floor(((view.west - ext.west) / span) * w),
      x1: Math.ceil(((view.east - ext.west) / span) * w),
      y0: Math.floor(((mercatorY(view.north) - ext.yNorth) / ySpan) * h),
      y1: Math.ceil(((mercatorY(view.south) - ext.yNorth) / ySpan) * h),
    }
  }

  /**
   * The whole map container's bounds. Not getBounds(): with camera padding
   * (a spot panel open, or left behind after one closed) that returns only
   * the padded inset, and the fill stopped at the inset's edge.
   */
  private viewBounds(): {
    west: number
    east: number
    north: number
    south: number
  } | null {
    const { clientWidth: w, clientHeight: h } = this.map.getContainer()
    if (!w || !h) return null
    try {
      const corners = [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ].map(([x, y]) => this.map.unproject([x, y]))
      const lngs = corners.map((c) => c.lng)
      const lats = corners.map((c) => c.lat)
      return {
        west: Math.min(...lngs),
        east: Math.max(...lngs),
        north: Math.max(...lats),
        south: Math.min(...lats),
      }
    } catch {
      return null
    }
  }

  private get fillSlot(): string {
    return this.style.slot ?? FILL_SLOT
  }

  private get clips(): boolean {
    return this.style.clipToWater !== false
  }

  private async renderOnce(fadeMs: number): Promise<void> {
    if (!this.frame || this.destroyed) return
    // Paint with the real coastline from the start, not the coarse mask
    // first and the real one a moment later.
    if (this.clips) await this.waterLoaded()
    // Unclipped, the water shapes are only needed for the coastline.
    else if (this.style.coastline) this.ensureWater()
    const frame = this.frame
    if (!frame || this.destroyed) return
    const ext = this.extent()
    const zoom = this.map.getZoom()
    const grid = await this.sampler.sample(frame, ext, this.clips)
    if (this.destroyed) return
    const from = this.morphFrom(frame, ext, zoom, fadeMs)
    if (from) {
      await this.morph(from, grid, frame, fadeMs)
      return
    }
    this.paintMask(grid, ext, zoom)
    this.paintColour(grid.values, grid.w, grid.h)
    const north = latFromMercatorY(ext.yNorth)
    const south = latFromMercatorY(ext.ySouth)
    const coordinates: [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ] = [
      [ext.west, north],
      [ext.east, north],
      [ext.east, south],
      [ext.west, south],
    ]

    // A style still loading (a theme swap mid-render) refuses sources and
    // layers; style.load renders again once it's ready.
    if (!this.style_()) return
    const slot = this.added[this.front] ? 1 - this.front : this.front
    const id = LAYER_IDS[slot]
    // That layer may still be fading out of the last change: end the fade
    // so it's hidden before its picture changes.
    this.fade?.finish()
    const shown = this.slotCanvases[slot]
    // Resizing clears it.
    const ctx = this.sizedContext(shown, this.canvas.width, this.canvas.height)
    if (!ctx) return
    ctx.drawImage(this.canvas, 0, 0)

    const source = this.map.getSource(id) as mapboxgl.CanvasSource | undefined
    if (source && this.added[slot]) {
      source.setCoordinates(coordinates)
      // A still canvas source re-reads its canvas only while playing.
      source.play()
    } else {
      this.map.addSource(id, {
        type: 'canvas',
        canvas: shown,
        coordinates,
        animate: false,
      })
      this.map.addLayer(
        {
          id,
          type: 'raster',
          source: id,
          paint: {
            'raster-opacity': 0,
            'raster-fade-duration': 0,
            'raster-resampling': 'linear',
            // Unlit: Mapbox Standard shades every layer by its light preset
            // (dusk in the dark map), which tinted the ramp dark.
            'raster-emissive-strength': 1,
          },
          ...(this.usesSlots() ? { slot: this.fillSlot } : {}),
        },
        this.usesSlots() ? undefined : this.firstSymbolLayer()
      )
      this.added[slot] = true
      this.stack = [...this.stack.filter((s) => s !== slot), slot]
      // Keep the coastline over the fill.
      if (this.map.getLayer(COAST_LAYER)) {
        this.map.moveLayer(
          COAST_LAYER,
          this.usesSlots() ? undefined : this.firstSymbolLayer()
        )
      }
    }
    // Let the map upload the picture before fading it in.
    await this.rendered(2)
    ;(this.map.getSource(id) as mapboxgl.CanvasSource | undefined)?.pause()
    if (this.destroyed) return

    // The style may have been swapped meanwhile, taking the layer with it;
    // style.load renders again.
    if (!this.style_() || !this.map.getLayer(id)) return

    this.crossFade(slot, fadeMs)
    this.front = slot
    this.shown = { ext, zoom, grid, frame }
  }

  /**
   * The values to morph a new frame from: what's on screen, if it's another
   * frame drawn for this same view, and there's time to morph.
   */
  private morphFrom(
    frame: Uint8Array,
    ext: Extent,
    zoom: number,
    ms: number
  ): FillValues | null {
    const shown = this.shown
    if (!shown || ms < MORPH_MIN_MS || shown.frame === frame) return null
    if (shown.zoom !== zoom || !sameExtent(shown.ext, ext)) return null
    if (!this.added[this.front] || !this.map.getLayer(LAYER_IDS[this.front])) {
      return null
    }
    return shown.grid
  }

  /**
   * Move the picture on screen from `from`'s values to `to`'s over `ms`:
   * each step blends the values and recolours them, so colours travel
   * along the ramp rather than one picture dissolving into the next. The
   * view hasn't moved, so the mask stays; only the colour is redrawn, in
   * place. A newer request ends it early and morphs on from where it got.
   */
  private async morph(
    from: FillValues,
    to: FillValues,
    frame: Uint8Array,
    ms: number
  ): Promise<void> {
    const shown = this.shown
    if (!shown) return
    this.fade?.finish()
    const slot = this.front
    const id = LAYER_IDS[slot]
    const start = performance.now()
    for (;;) {
      const t = Math.min(1, (performance.now() - start) / ms)
      const values = t >= 1 ? to.values : blendValues(from.values, to.values, t)
      this.paintColour(values, to.w, to.h)
      const source = this.map.getSource(id) as mapboxgl.CanvasSource | undefined
      if (!source || !this.style_()) return
      const ctx = this.sizedContext(
        this.slotCanvases[slot],
        this.canvas.width,
        this.canvas.height
      )
      ctx?.drawImage(this.canvas, 0, 0)
      source.play()
      // Every other map frame (~30 steps a second): smooth for colour, and
      // half the picture uploads.
      await this.rendered(MORPH_STEP_FRAMES)
      ;(this.map.getSource(id) as mapboxgl.CanvasSource | undefined)?.pause()
      this.shown = {
        ext: shown.ext,
        zoom: shown.zoom,
        grid: { ...to, values },
        frame: t >= 1 ? frame : null,
      }
      if (t >= 1 || this.dirty || this.destroyed) return
    }
  }

  /**
   * Fade layer `slot` in over `ms`, and the one it replaces out, keeping the
   * fill's cover constant throughout (crossFadeOpacities). Driven per frame:
   * Mapbox's own opacity transitions are linear in each layer, which is the
   * mid-fade dip this avoids.
   */
  private crossFade(slot: number, ms: number): void {
    this.fade?.finish()
    const id = LAYER_IDS[slot]
    const otherSlot = 1 - slot
    const other =
      slot !== this.front && this.map.getLayer(LAYER_IDS[otherSlot])
        ? LAYER_IDS[otherSlot]
        : null
    const onTop = this.stack.indexOf(slot) > this.stack.indexOf(otherSlot)
    const opacity = this.style.opacity
    const instant = { duration: 0, delay: 0 }
    for (const layer of other ? [id, other] : [id]) {
      this.map.setPaintProperty(layer, 'raster-opacity-transition', instant)
    }
    const apply = (t: number): boolean => {
      if (this.destroyed || !this.style_() || !this.map.getLayer(id)) {
        return false
      }
      if (other && this.map.getLayer(other)) {
        const o = crossFadeOpacities(t, opacity, onTop)
        this.map.setPaintProperty(id, 'raster-opacity', o.incoming)
        this.map.setPaintProperty(other, 'raster-opacity', o.outgoing)
      } else {
        this.map.setPaintProperty(id, 'raster-opacity', t * opacity)
      }
      return true
    }
    if (ms <= 0) {
      apply(1)
      return
    }
    const start = performance.now()
    const fade = {
      raf: 0,
      finish: (): void => {
        cancelAnimationFrame(fade.raf)
        if (this.fade === fade) this.fade = null
        apply(1)
      },
    }
    const step = (): void => {
      const t = (performance.now() - start) / ms
      if (t >= 1) {
        fade.finish()
        return
      }
      if (!apply(t)) {
        this.cancelFade()
        return
      }
      fade.raf = requestAnimationFrame(step)
    }
    this.fade = fade
    apply(0)
    fade.raf = requestAnimationFrame(step)
  }

  /** Stop the fade where it is (its layers are going away). */
  private cancelFade(): void {
    if (this.fade) cancelAnimationFrame(this.fade.raf)
    this.fade = null
  }

  /** Resolves after the map has drawn `frames` more frames (or a timeout). */
  private rendered(frames: number): Promise<void> {
    return new Promise((resolve) => {
      let left = frames
      const done = (): void => {
        clearTimeout(timer)
        this.map.off('render', onRender)
        resolve()
      }
      const onRender = (): void => {
        if (--left <= 0) done()
      }
      // A hidden tab draws nothing; don't wait on it.
      const timer = setTimeout(done, RENDER_TIMEOUT_MS)
      this.map.on('render', onRender)
      this.map.triggerRepaint()
    })
  }

  /**
   * Under the labels, so place names stay readable over the fill (classic
   * styles; Standard ones use FILL_SLOT instead).
   */
  private firstSymbolLayer(): string | undefined {
    return this.style_()?.layers?.find((l) => l.type === 'symbol')?.id
  }
}

function sameExtent(a: Extent, b: Extent): boolean {
  return (
    a.west === b.west &&
    a.east === b.east &&
    a.yNorth === b.yNorth &&
    a.ySouth === b.ySouth
  )
}
