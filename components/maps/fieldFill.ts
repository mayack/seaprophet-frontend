import type mapboxgl from 'mapbox-gl'
import type { ParticleField } from './particleEngine'
import { seaPolygons, type TileFeature } from './waterBodies'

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
 * out on a coarse grid (about as fine as the 0.25° data; see MAX_PIXELS); the
 * mask is drawn at about screen resolution, anti-aliased, so the coastline
 * stays crisp.
 * Mapbox carries the image through pans and zooms; it's re-rendered when the
 * camera settles, and again once the map's tiles for the new view arrive.
 *
 * Two image layers take turns: the new image loads into the hidden one, then
 * the two cross-fade, so neither a new frame nor a re-render ever flashes.
 */

/**
 * Fill ramp entry: [value, r, g, b] or [value, r, g, b, alpha] (alpha 0..1,
 * default 1). Colour and alpha blend smoothly between stops.
 */
export type FillStop =
  | [number, number, number, number]
  | [number, number, number, number, number]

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
const LABEL_SOURCE_LAYER = 'place_label'
const LABEL_LAYERS = [
  'field-fill-label-country',
  'field-fill-label-major',
  'field-fill-label-minor',
] as const
const LABEL_SLOT = 'top'
// Mapbox Standard's slot above land and water but below roads and labels,
// unless the style asks for another (FieldFillStyle.slot).
const FILL_SLOT = 'bottom'
// Coarse grid budget: every pixel is a field sample on the main thread
// (~50 ms here). 500 across reach the 0.25° data's own spacing once the
// painted area is under ~125° wide (about zoom 3.5); wider, the screen
// itself is ~0.25° a pixel, so a finer grid wouldn't show.
const MAX_PIXELS = 250_000
const MAX_SIDE = 1024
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
// Colour table entries across the ramp: 256 stepped visibly at the low end,
// where the wind ramp changes colour fastest.
const LUT_SIZE = 4096

interface Extent {
  west: number
  east: number
  /** Normalised Web Mercator y (0 = north edge, 1 = south edge). */
  yNorth: number
  ySouth: number
}

function mercatorY(lat: number): number {
  const rad = (lat * Math.PI) / 180
  return (1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2
}

function latFromMercatorY(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
}

/**
 * RGBA lookup, LUT_SIZE entries spanning 0..the last stop's value, unrounded
 * so the paint can dither (see paint).
 */
function buildLut(stops: FillStop[]): Float32Array {
  const lut = new Float32Array(LUT_SIZE * 4)
  const max = stops[stops.length - 1][0]
  for (let i = 0; i < LUT_SIZE; i++) {
    const value = (i / (LUT_SIZE - 1)) * max
    let k = 0
    while (k < stops.length - 2 && value > stops[k + 1][0]) k++
    const [v0, r0, g0, b0, a0 = 1] = stops[k]
    const [v1, r1, g1, b1, a1 = 1] = stops[k + 1]
    const t = Math.max(0, Math.min(1, (value - v0) / (v1 - v0)))
    lut[i * 4] = r0 + (r1 - r0) * t
    lut[i * 4 + 1] = g0 + (g1 - g0) * t
    lut[i * 4 + 2] = b0 + (b1 - b0) * t
    lut[i * 4 + 3] = 255 * (a0 + (a1 - a0) * t)
  }
  return lut
}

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
  private lut: Float32Array
  private lutScale: number
  private canvas = document.createElement('canvas')
  private frame: Uint8Array | null = null
  private painted: PaintedAlpha | null = null
  // Which layer is showing, and each layer's current blob URL.
  private front = 0
  private urls: (string | null)[] = [null, null]
  private added = [false, false]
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
    this.added = [false, false]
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
    this.lut = buildLut(style.colorStops)
    this.lutScale =
      (LUT_SIZE - 1) / style.colorStops[style.colorStops.length - 1][0]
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
   * Our place names: Mapbox Standard's country and settlement label layers
   * (same data, filters, sizes and order), painted as placeLabels says and
   * without the settlement dots.
   */
  private addLabelLayers(): void {
    const paint = this.labelPaint()
    if (!paint || !this.usesSlots()) return
    const name: mapboxgl.ExpressionSpecification = [
      'coalesce',
      ['get', 'name_en'],
      ['get', 'name'],
    ]
    const worldview: mapboxgl.ExpressionSpecification = [
      'match',
      ['get', 'worldview'],
      ['all', 'US'],
      true,
      false,
    ]
    const font = (weight: string): string[] => [
      `Inter ${weight}`,
      `Arial Unicode MS ${weight === 'Regular' ? 'Regular' : 'Bold'}`,
    ]
    const layers: mapboxgl.SymbolLayerSpecification[] = [
      {
        id: LABEL_LAYERS[0],
        type: 'symbol',
        source: WATER_SOURCE,
        'source-layer': LABEL_SOURCE_LAYER,
        minzoom: 1,
        maxzoom: 10,
        filter: [
          'all',
          [
            'match',
            ['get', 'class'],
            ['country', 'disputed_country'],
            true,
            false,
          ],
          worldview,
        ],
        layout: {
          'text-field': name,
          'text-font': font('Medium'),
          'text-size': [
            'interpolate',
            ['cubic-bezier', 0.2, 0, 0.7, 1],
            ['zoom'],
            1,
            ['step', ['get', 'symbolrank'], 11, 4, 9, 5, 8],
            9,
            ['step', ['get', 'symbolrank'], 22, 4, 19, 5, 17],
          ],
          'text-max-width': 6,
        },
        paint,
      },
      {
        id: LABEL_LAYERS[1],
        type: 'symbol',
        source: WATER_SOURCE,
        'source-layer': LABEL_SOURCE_LAYER,
        minzoom: 2,
        maxzoom: 15,
        filter: [
          'all',
          ['<=', ['get', 'filterrank'], 3],
          [
            'match',
            ['get', 'class'],
            ['settlement', 'disputed_settlement'],
            true,
            false,
          ],
          worldview,
          [
            'step',
            ['zoom'],
            false,
            2,
            ['<=', ['get', 'symbolrank'], 6],
            4,
            ['<', ['get', 'symbolrank'], 7],
            6,
            ['<', ['get', 'symbolrank'], 8],
            7,
            ['<', ['get', 'symbolrank'], 10],
            10,
            ['<', ['get', 'symbolrank'], 11],
            11,
            ['<', ['get', 'symbolrank'], 13],
            12,
            ['<', ['get', 'symbolrank'], 15],
            13,
            ['>=', ['get', 'symbolrank'], 11],
            14,
            ['>=', ['get', 'symbolrank'], 15],
          ],
        ],
        layout: {
          'text-field': name,
          'text-font': font('Medium'),
          'symbol-sort-key': ['get', 'symbolrank'],
          'text-size': [
            'interpolate',
            ['cubic-bezier', 0.2, 0, 0.9, 1],
            ['zoom'],
            3,
            ['step', ['get', 'symbolrank'], 13, 6, 11],
            6,
            ['step', ['get', 'symbolrank'], 18, 6, 16, 7, 14],
            8,
            ['step', ['get', 'symbolrank'], 20, 9, 16, 10, 14],
            15,
            ['step', ['get', 'symbolrank'], 24, 9, 20, 12, 16, 15, 14],
          ],
          'text-max-width': 7,
        },
        paint,
      },
      {
        id: LABEL_LAYERS[2],
        type: 'symbol',
        source: WATER_SOURCE,
        'source-layer': LABEL_SOURCE_LAYER,
        minzoom: 2,
        maxzoom: 13,
        filter: [
          'all',
          ['<=', ['get', 'filterrank'], 3],
          [
            'match',
            ['get', 'class'],
            ['settlement', 'disputed_settlement'],
            true,
            false,
          ],
          worldview,
          [
            'step',
            ['zoom'],
            ['>', ['get', 'symbolrank'], 6],
            4,
            ['>=', ['get', 'symbolrank'], 7],
            6,
            ['>=', ['get', 'symbolrank'], 8],
            7,
            ['>=', ['get', 'symbolrank'], 10],
            10,
            ['>=', ['get', 'symbolrank'], 11],
            11,
            ['>=', ['get', 'symbolrank'], 13],
            12,
            ['>=', ['get', 'symbolrank'], 15],
          ],
        ],
        layout: {
          'text-field': name,
          'text-font': font('Regular'),
          'symbol-sort-key': ['get', 'symbolrank'],
          'text-size': [
            'interpolate',
            ['cubic-bezier', 0.2, 0, 0.9, 1],
            ['zoom'],
            3,
            ['step', ['get', 'symbolrank'], 11, 9, 10],
            6,
            ['step', ['get', 'symbolrank'], 14, 9, 12, 12, 10],
            8,
            ['step', ['get', 'symbolrank'], 16, 9, 14, 12, 12, 15, 10],
            13,
            ['step', ['get', 'symbolrank'], 22, 9, 20, 12, 16, 15, 14],
          ],
          'text-max-width': 7,
        },
        paint,
      },
    ]
    for (const layer of layers) {
      if (!this.map.getLayer(layer.id)) {
        this.map.addLayer({ ...layer, slot: LABEL_SLOT })
      }
    }
  }

  destroy(): void {
    this.destroyed = true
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
    for (const url of this.urls) if (url) URL.revokeObjectURL(url)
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
    const bounds = this.map.getBounds()
    if (!bounds || this.map.getZoom() < WORLD_ZOOM) return world
    let west = bounds.getWest()
    let east = bounds.getEast()
    const dx = (east - west) * MARGIN
    west -= dx
    east += dx
    if (east - west >= 360) {
      west = -180
      east = 180
    }
    const yN = mercatorY(Math.min(bounds.getNorth(), MAX_MERCATOR_LAT))
    const yS = mercatorY(Math.max(bounds.getSouth(), -MAX_MERCATOR_LAT))
    const dy = (yS - yN) * MARGIN
    return {
      west,
      east,
      yNorth: Math.max(world.yNorth, yN - dy),
      ySouth: Math.min(world.ySouth, yS + dy),
    }
  }

  /**
   * Paint the current frame over `ext`, as seen at `zoom`, into the canvas.
   */
  private paint(frame: Uint8Array, ext: Extent, zoom: number): void {
    const { field, lut, lutScale, clips } = this

    // Coarse grid: the colour, and where the land mask puts the sea (the
    // stand-in until the map's water shapes are loaded).
    const aspect = (ext.east - ext.west) / 360 / (ext.ySouth - ext.yNorth)
    const w = Math.max(
      1,
      Math.min(MAX_SIDE, Math.round(Math.sqrt(MAX_PIXELS * aspect)))
    )
    const h = Math.max(1, Math.min(MAX_SIDE, Math.round(MAX_PIXELS / w)))
    const lonStep = (ext.east - ext.west) / w
    const yStep = (ext.ySouth - ext.yNorth) / h
    const colour = new ImageData(w, h)
    const rgba = colour.data
    const maskSea = new Uint8Array(w * h)
    for (let j = 0; j < h; j++) {
      const lat = latFromMercatorY(ext.yNorth + (j + 0.5) * yStep)
      for (let i = 0; i < w; i++) {
        const lon = ext.west + (i + 0.5) * lonStep
        const k = j * w + i
        if (clips)
          maskSea[k] = field.coverage
            ? field.coverage(lon, lat) >= 0.5
              ? 1
              : 0
            : !field.allows || field.allows(lon, lat)
              ? 1
              : 0
        const s = field.sample(frame, lon, lat)
        if (!s) continue
        const l = Math.min(LUT_SIZE - 1, Math.round(s.value * lutScale)) * 4
        // Dither by up to half a level (the store rounds to the nearest), so
        // long, gentle gradients don't break into 8-bit bands.
        const d = Math.random() - 0.5
        rgba[k * 4] = lut[l] + d
        rgba[k * 4 + 1] = lut[l + 1] + d
        rgba[k * 4 + 2] = lut[l + 2] + d
        rgba[k * 4 + 3] = lut[l + 3]
      }
    }

    // Unclipped, there's no coastline to keep crisp: the coarse grid is the
    // image, and Mapbox's linear resampling smooths it on screen.
    if (!this.clips) {
      const out = this.sizedContext(this.canvas, w, h)
      out?.putImageData(colour, 0, 0)
      this.painted = null
      return
    }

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
    const out = this.sizedContext(this.canvas, fw, fh)
    if (!mask || !scratch || !out) return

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

    // Colour, cut to the mask.
    scratch.putImageData(colour, 0, 0)
    out.imageSmoothingEnabled = true
    out.drawImage(this.scratchCanvas, 0, 0, fw, fh)
    out.globalCompositeOperation = 'destination-in'
    out.drawImage(this.maskCanvas, 0, 0)
    out.globalCompositeOperation = 'source-over'

    // Particles follow the mask (not the ramp's alpha, so crests stay on
    // calm water the fill leaves clear), kept at the coarse size.
    scratch.clearRect(0, 0, w, h)
    scratch.drawImage(this.maskCanvas, 0, 0, w, h)
    const shrunk = scratch.getImageData(0, 0, w, h).data
    const alpha = new Uint8Array(w * h)
    for (let k = 0; k < alpha.length; k++) alpha[k] = shrunk[k * 4 + 3]
    this.painted = { ext, w, h, alpha }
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
    const view = this.map.getBounds()
    if (!view) return { x0: 0, x1: -1, y0: 0, y1: -1 }
    const span = ext.east - ext.west
    const ySpan = ext.ySouth - ext.yNorth
    return {
      x0: Math.floor(((view.getWest() - ext.west) / span) * w),
      x1: Math.ceil(((view.getEast() - ext.west) / span) * w),
      y0: Math.floor(((mercatorY(view.getNorth()) - ext.yNorth) / ySpan) * h),
      y1: Math.ceil(((mercatorY(view.getSouth()) - ext.yNorth) / ySpan) * h),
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
    this.paint(frame, ext, this.map.getZoom())
    const blob = await new Promise<Blob | null>((resolve) =>
      this.canvas.toBlob(resolve, 'image/png')
    )
    if (!blob || this.destroyed) return
    const url = URL.createObjectURL(blob)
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

    const slot = this.added[this.front] ? 1 - this.front : this.front
    const id = LAYER_IDS[slot]
    const loaded = this.sourceLoaded(id)
    // A style still loading (a theme swap mid-render) refuses sources and
    // layers; style.load renders again once it's ready.
    if (!this.style_()) {
      URL.revokeObjectURL(url)
      return
    }
    const source = this.map.getSource(id) as mapboxgl.ImageSource | undefined
    if (source && this.added[slot]) {
      source.updateImage({ url, coordinates })
    } else {
      this.map.addSource(id, { type: 'image', url, coordinates })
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
      // Keep the coastline over the fill.
      if (this.map.getLayer(COAST_LAYER)) {
        this.map.moveLayer(
          COAST_LAYER,
          this.usesSlots() ? undefined : this.firstSymbolLayer()
        )
      }
    }
    await loaded
    if (this.destroyed) {
      URL.revokeObjectURL(url)
      return
    }
    const old = this.urls[slot]
    this.urls[slot] = url
    if (old) URL.revokeObjectURL(old)

    // The style may have been swapped while the image loaded, taking the
    // layer with it; style.load renders again.
    if (!this.style_() || !this.map.getLayer(id)) return

    // Cross-fade: the new image in, the other out.
    const transition = { duration: fadeMs, delay: 0 }
    const other = LAYER_IDS[1 - slot]
    this.map.setPaintProperty(id, 'raster-opacity-transition', transition)
    this.map.setPaintProperty(id, 'raster-opacity', this.style.opacity)
    if (slot !== this.front && this.map.getLayer(other)) {
      this.map.setPaintProperty(other, 'raster-opacity-transition', transition)
      this.map.setPaintProperty(other, 'raster-opacity', 0)
    }
    this.front = slot
  }

  /** Resolves once Mapbox has loaded source `id`'s image (or after a timeout). */
  private sourceLoaded(id: string): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer)
        this.map.off('sourcedata', onData)
        resolve()
      }
      const onData = (e: mapboxgl.MapSourceDataEvent): void => {
        if (e.sourceId === id && e.isSourceLoaded) done()
      }
      const timer = setTimeout(done, LOAD_TIMEOUT_MS)
      this.map.on('sourcedata', onData)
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
