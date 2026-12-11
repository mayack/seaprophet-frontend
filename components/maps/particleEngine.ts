import type mapboxgl from 'mapbox-gl'
import type { FieldFillStyle } from './fieldFill'
import {
  CanvasOverlayLayer,
  type OverlayBlend,
  PARTICLES_LAYER_ID,
} from './canvasOverlayLayer'
import { CrowdGrid } from './crowdGrid'
import { GlobeCulling } from './globeCulling'
import { layerBeforeId } from './mapLayerStack'
import {
  zoomDensityFactor,
  zoomSizeFactor,
  zoomSpeedFactor,
} from './particleZoom'

/**
 * Windy-style animated particles, drawn with Canvas2D and shown through a GL
 * layer under the map's pins (canvasOverlayLayer.ts), for any flow field
 * the map shows: wind, swell. Each field decodes its own frames and supplies
 * its colour ramp (see ParticleField); everything else here is shared.
 *
 * Particles live in GEOGRAPHIC space (lon/lat) and are advected by the
 * field each animation frame, then projected through `map.project`, so they
 * track pans/zooms and work under any projection — including globe, which
 * killed the Mapbox raster-particle attempt.
 *
 * A field picks its look (ParticleStyle): wind draws streaks, swell draws
 * short wave crests with no tail. A streak is a short tail drawn from the
 * particle's own recent positions, and the canvas is cleared and redrawn
 * from scratch every frame. This replaced the
 * classic "fade the whole canvas a little each frame" trick, which can't be
 * made clean on an 8-bit canvas: once a pixel's alpha drops to ~7/255,
 * keeping 93% of it rounds straight back up, so every path a particle ever
 * took stayed behind at ~3% opacity and built up into scratch-like streaks.
 * It also smeared on pan/zoom, because the painted history was in screen
 * space. Tails are stored in geographic space instead, so they re-project
 * with the map and leave nothing behind.
 *
 * Canvas2D over WebGL is deliberate: a few thousand short polylines per frame
 * is trivial for 2D canvas, there's no GL state to fight Mapbox over, and the
 * whole engine stays debuggable. Segments are batched by colour and fade
 * level, so a frame is a few dozen strokes, not thousands.
 */

const LINE_WIDTH = 1.3
// Lines never get thinner than this when zoomed out (the zoom size scales
// LINE_WIDTH); thinner, faded tails all but vanished.
const MIN_LINE_WIDTH = 1
// Crests: half-length of the line across the direction of travel. Kept
// straight: bowing the middle forward made a chevron, which read as birds
// or planes flying rather than waves.
const CREST_HALF_PX = 3
// Tail: one stored position every TRAIL_STEP frames, TRAIL_POINTS of them.
// The drawn tail is a fixed STREAK_LENGTH_PX (× the zoom size) traced back
// along that path, so speed shows in how fast streaks move, not how long they
// are; a path shorter than that (slow air, just spawned) is extended
// straight back along the flow.
const TRAIL_POINTS = 12
const STREAK_LENGTH_PX = 28
// A tail's opacity falls off as (1 − distance from head / length)^this, so
// only the head is solid and the rest trails away rather than reading as a
// stripe. Drawn in pieces of at most TAIL_PIECE_PX so the fade is smooth.
const TAIL_FADE_POWER = 2
const TAIL_PIECE_PX = 2
const TRAIL_STEP = 2
// While the camera is moving, every frame would re-project every tail point.
// Only the newest few are re-projected and drawn then; the full tail comes
// back on the first frame after the move.
const MOVING_TRAIL_POINTS = 3
// Alpha is quantised into this many levels to batch strokes.
const ALPHA_LEVELS = 10
// Line-width steps for ParticleStyle.widthByValue (each a stroke pass).
const SIZE_CLASSES = 4
// Target on-screen speed: a fresh ~8 m/s breeze moves ~1.4 px/frame at
// coastal zooms. The geographic step per frame is derived from this against
// the current meters-per-pixel, scaled down when zoomed out (particleZoom.ts).
const TARGET_PX_PER_FRAME_AT_8MS = 1.4
// Random tries to place a respawning particle somewhere the field allows
// (e.g. on water) before giving up for this frame.
const SPAWN_TRIES = 10
// A single frame's step longer than this is a wrap (antimeridian, globe
// horizon), not motion: respawn rather than draw a line across the screen.
const MAX_STEP_PX = 20
const MAX_PARTICLES = 6000
// A particle this far past the screen edge has left the view: respawn it
// inside rather than keep spending it off screen. Leaves room for its tail.
const OFFSCREEN_MARGIN_PX = 40
// Of the SPAWN_TRIES, how many insist on a below-average crowding cell
// (see CrowdGrid).
const SPARSE_SPAWN_TRIES = 6
// Below this visibility (see setVisibility) a particle is as good as hidden:
// respawn it somewhere it shows rather than spend it on an invisible spot.
const MIN_VISIBILITY = 0.05
// Device-pixel ratio is capped: 3× phones would quadruple fill cost for no
// visible gain on 1px lines.
const MAX_DPR = 2

/** Colour ramp entry: [min value, r, g, b, alpha at the head of the tail]. */
export type ColorStop = [number, number, number, number, number]

/** How a field's particles look and move. */
export interface ParticleStyle {
  /**
   * 'streak': a fading tail traced from the particle's recent positions
   * (wind). 'crest': a short straight line across the flow with no tail,
   * like a wave front (swell).
   */
  shape: 'streak' | 'crest'
  /**
   * Multiplier on the base on-screen speed (1 = 8 m/s → 1.4 px/frame at
   * coastal zooms; slower zoomed out).
   */
  speedScale: number
  /** One particle per this many CSS px² of canvas. */
  pxPerParticle: number
  /** Lifetime in frames, randomised per particle so respawns don't pulse. */
  minLifeFrames: number
  maxLifeFrames: number
  /** Fade in after spawning and out before dying, so neither pops. */
  fadeInFrames: number
  fadeOutFrames: number
  /**
   * Exaggerates speed differences: on-screen speed goes as
   * (speed / 8 m/s)^speedContrast, so above 1 fast flow pulls further ahead
   * of slow (8 m/s itself is unchanged). Default 1, proportional.
   */
  speedContrast?: number
  /**
   * Tail length as this many frames of the particle's own motion, so faster
   * flow draws longer trails (Windy's look), clamped to tailMinPx..tailMaxPx
   * (× the zoom size). Omitted: a fixed STREAK_LENGTH_PX.
   */
  tailFrames?: number
  tailMinPx?: number
  tailMaxPx?: number
  /** Tail fade exponent (see TAIL_FADE_POWER). */
  tailFadePower?: number
  /** Line width in CSS px at zoom size 1 (see LINE_WIDTH). */
  lineWidth?: number
  /**
   * Line ends. Default: butt on streaks (a faded tail is many short pieces,
   * and round caps overlapping at each join beaded it), round on crests.
   * Round suits short streaks drawn at one opacity (tailFadePower 0).
   */
  lineCap?: CanvasLineCap
  /**
   * Each particle gets its own brightness, a random 1 − this .. 1 of the
   * ramp's opacity, so a dense field shimmers rather than reading as rows
   * of identical marks. Default 0: all alike.
   */
  opacityJitter?: number
  /** Crests: half-length in CSS px at zoom size 1 (see CREST_HALF_PX). */
  crestHalfPx?: number
  /**
   * Crests: each is turned by its own random angle, up to ± this many
   * degrees, so a smooth field doesn't read as rows of combed-parallel
   * marks. Default 0.
   */
  angleJitterDeg?: number
  /**
   * False: on-screen speed stays the same at every zoom, as on Windy,
   * instead of slowing down zoomed out (zoomSpeedFactor). Default true.
   */
  slowWhenZoomedOut?: boolean
  /**
   * How steeply the zoomed-out slowdown falls: speed halves every 1/slope
   * zoom levels below zoom 8. Default 0.75 (≈35% at zoom 6).
   */
  zoomOutSpeedSlope?: number
  /**
   * Zoomed out, marks shrink (zoomSizeFactor) no further than this fraction
   * of their zoom-8 size. Default no floor.
   */
  minZoomSize?: number
  /**
   * Zoomed in, marks grow (zoomSizeFactor) no further than this fraction of
   * their zoom-8 size. Default no cap.
   */
  maxZoomSize?: number
  /**
   * True: line width doesn't shrink zoomed out with the rest of the mark
   * (only grows zoomed in), so small marks stay solid strokes rather than
   * thin wisps. Default false.
   */
  keepWidthZoomedOut?: boolean
  /**
   * Caps how many times more particles there are zoomed out than at zoom 8
   * (zoomDensityFactor reaches ~4.6× at zoom 4). Default no cap.
   */
  maxZoomedOutDensity?: number
  /**
   * Multiplies the count by zoom: [zoom, factor] stops, ascending, linear
   * between and held past either end. Default 1 everywhere.
   */
  densityByZoom?: [number, number][]
  /**
   * Multiplies the on-screen speed by zoom, on top of the zoomed-out
   * slowdown: [zoom, factor] stops as densityByZoom. Default 1.
   */
  speedByZoom?: [number, number][]
  /**
   * Line width by the field's value instead of one width for all: `width0`
   * CSS px (at zoom size 1) at `value0` and below, `width1` at `value1` and
   * above, in SIZE_CLASSES steps between. Bigger waves, bolder marks. With
   * `crestHalf0`/`crestHalf1`, a crest's half-length follows the value the
   * same way (instead of crestHalfPx), so small seas keep long, thin marks
   * rather than shrinking into dots.
   */
  widthByValue?: {
    value0: number
    value1: number
    width0: number
    width1: number
    crestHalf0?: number
    crestHalf1?: number
  }
  /**
   * Crests: smeared back along their travel, as Windy's waves are, into a
   * soft brushed mark: the crest repeated every `stepPx` behind itself, up
   * between a minimum and a maximum length set by zoom (`byZoom`: [zoom,
   * minPx, maxPx] stops, highest zoom first, CSS px at zoom size 1, linear
   * between and held past the ends), by its speed: none at `fromSpeed` CSS
   * px/frame or slower up to the maximum from `fullSpeed` (both before the
   * zoomed-out slowdown), never under the minimum. So fast long-period seas smear and slow
   * short ones stay thin strokes, and the minimum can turn small seas from
   * hairlines into stubby marks zoomed out, as on Windy. Fades from the
   * leading edge to nothing at the back as (1 − t)^`fadePower`.
   */
  crestSmear?: {
    fromSpeed: number
    fullSpeed: number
    byZoom: [number, number, number][]
    stepPx: number
    fadePower: number
  }
  /**
   * Crests: each a random fraction longer or shorter, up to ± this, so marks
   * don't read as a uniform hatching. Default 0.
   */
  lengthJitter?: number
  /** Overlay-style blending instead of painting (CanvasOverlayLayer.overlay). */
  overlay?: OverlayBlend
}

/** The wind look, and the default: ≈590 streaks on a 1440×900 viewport at zoom 8. */
const STREAK_STYLE: ParticleStyle = {
  shape: 'streak',
  // ≈1.8 px/frame at 8 m/s; with speedContrast, ≈0.6 at 4 m/s, ≈5 at 16.
  speedScale: 1.3,
  speedContrast: 1.5,
  pxPerParticle: 2200,
  // Streaks live until they drift off screen (see OFFSCREEN_MARGIN_PX); this
  // long lifetime (30–60 s) only recycles the few stuck circling in place,
  // so the flow doesn't twinkle with constant fade-outs.
  minLifeFrames: 1800,
  maxLifeFrames: 3600,
  fadeInFrames: 8,
  fadeOutFrames: 15,
}

/** A field at one point: velocity (m/s east, north) and the colour value. */
export interface FieldSample {
  u: number
  v: number
  value: number
}

/**
 * What the engine animates. A field decodes its own frame format and may
 * fence particles out of places (swell keeps them off land).
 */
export interface ParticleField {
  /** One frame at a point, or null where there is no data (land, ice). */
  sample(frame: Uint8Array, lon: number, lat: number): FieldSample | null
  /** Ramp keyed by FieldSample.value, ascending. */
  colorStops: ColorStop[]
  /**
   * The same ramp (same values) in deeper colours for the light map, where
   * the bright ones fade into it. Omitted: colorStops on both.
   */
  lightColorStops?: ColorStop[]
  /** Below this speed (m/s) a particle would sit still forever: respawn it. */
  minSpeed: number
  /** False where particles may not be. Omitted: allowed everywhere. */
  allows?: (lon: number, lat: number) => boolean
  /**
   * How open a point is to the field, 0..1, varying smoothly across the
   * edge that `allows` draws (e.g. the coast). The fill uses it to draw
   * that edge smoothly. Omitted: `allows` as 0 or 1.
   */
  coverage?: (lon: number, lat: number) => number
  /** Omitted: wind-style streaks. */
  style?: ParticleStyle
  /** A colour fill under the particles, keyed by value (see fieldFill.ts). */
  fill?: FieldFillStyle
}

/** strokeStyle per (colour, alpha level). */
function bucketStyles(stops: ColorStop[]): string[] {
  return stops.flatMap(([, r, g, b, a]) =>
    Array.from(
      { length: ALPHA_LEVELS },
      (_, level) =>
        `rgba(${r},${g},${b},${((a * (level + 1)) / ALPHA_LEVELS).toFixed(3)})`
    )
  )
}

/** [minPx, maxPx] at `zoom` from [zoom, minPx, maxPx] stops, highest first. */
/** A [zoom, factor] stops multiplier at `zoom` (1 without stops). */
function byZoom(stops: [number, number][] | undefined, zoom: number): number {
  if (!stops || stops.length === 0) return 1
  if (zoom <= stops[0][0]) return stops[0][1]
  for (let i = 1; i < stops.length; i++) {
    const [z1, f1] = stops[i]
    if (zoom <= z1) {
      const [z0, f0] = stops[i - 1]
      return f0 + ((f1 - f0) * (zoom - z0)) / (z1 - z0)
    }
  }
  return stops[stops.length - 1][1]
}

function smearAtZoom(
  stops: [number, number, number][],
  zoom: number
): [number, number] {
  const first = stops[0]
  if (zoom >= first[0]) return [first[1], first[2]]
  for (let i = 1; i < stops.length; i++) {
    const [z1, min1, max1] = stops[i]
    if (zoom >= z1) {
      const [z0, min0, max0] = stops[i - 1]
      const t = (z0 - zoom) / (z0 - z1)
      return [min0 + (min1 - min0) * t, max0 + (max1 - max0) * t]
    }
  }
  const last = stops[stops.length - 1]
  return [last[1], last[2]]
}

function colorIndex(stops: ColorStop[], value: number): number {
  for (let i = stops.length - 1; i >= 0; i--) {
    if (value >= stops[i][0]) return i
  }
  return 0
}

interface Particle {
  lon: number
  lat: number
  age: number
  life: number
  color: number
  // Line-width step (ParticleStyle.widthByValue), 0 without one.
  size: number
  // Tail ring buffer: geographic positions plus their projected screen
  // positions, valid for the camera `epoch` they were projected in.
  tLon: Float64Array
  tLat: Float64Array
  tX: Float32Array
  tY: Float32Array
  count: number
  head: number // index of the newest stored point
  epoch: number
  // Current position on screen (projected in camera `xEpoch`), and the last
  // step's screen direction.
  x: number
  y: number
  xEpoch: number
  dx: number
  dy: number
  // 0..1, from setVisibility at the particle's position; scales its opacity.
  shown: number
  // 0..1, this particle's own brightness (ParticleStyle.opacityJitter).
  bright: number
  // This particle's own length factor (ParticleStyle.lengthJitter).
  lengthScale: number
  // This particle's own tilt, as cos/sin (ParticleStyle.angleJitterDeg).
  tiltCos: number
  tiltSin: number
}

/**
 * How visible a point is, 0..1, or null where it isn't known (e.g. outside
 * the area the fill last painted).
 */
export type VisibilityFn = (lon: number, lat: number) => number | null

export class ParticleEngine {
  private map: mapboxgl.Map
  private canvas: HTMLCanvasElement
  private layer: CanvasOverlayLayer
  private ctx: CanvasRenderingContext2D
  private field: ParticleField | null = null
  private style: ParticleStyle = STREAK_STYLE
  private bucketStyles: string[] = []
  private light = false
  private frame: Uint8Array | null = null
  private visibility: VisibilityFn | null = null
  // Cross-fade state: while blending, samples lerp prevFrame -> frame so a
  // timeline step reshapes the flow smoothly instead of snapping.
  private prevFrame: Uint8Array | null = null
  private blendStart = 0
  private blendDuration = 0
  private particles: Particle[] = []
  private raf = 0
  private paused = false
  private width = 0 // CSS px
  private height = 0
  // Bumped on every camera change; cached tail projections from an older
  // epoch are stale.
  private epoch = 0
  private moving = false
  // This frame's particle size by zoom (zoomSizeFactor).
  private zoomSize = 1
  // This frame's on-screen speed factor by zoom (zoomSpeedFactor).
  private zoomSpeed = 1
  private crowd = new CrowdGrid()
  private globe: GlobeCulling
  // Segment buffers per (colour, alpha level): x0,y0,x1,y1 runs.
  private buckets: number[][] = []
  private resizeHandler = (): void => this.resize()
  private moveStartHandler = (): void => {
    this.moving = true
  }
  private moveHandler = (): void => {
    this.epoch++
  }
  private moveEndHandler = (): void => {
    this.moving = false
    this.epoch++
  }

  constructor(map: mapboxgl.Map) {
    this.map = map
    this.globe = new GlobeCulling(map)
    // Drawn off-DOM, then shown through a GL layer in the map's own stack,
    // under the pins and clusters (see CanvasOverlayLayer).
    this.canvas = document.createElement('canvas')
    this.layer = new CanvasOverlayLayer(this.canvas)
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('2d canvas unavailable')
    this.ctx = ctx
    this.resize()
    map.on('resize', this.resizeHandler)
    map.on('movestart', this.moveStartHandler)
    map.on('move', this.moveHandler)
    map.on('moveend', this.moveEndHandler)
    // A style swap (theme toggle) drops custom layers: add it back.
    map.on('style.load', this.addLayer)
    this.addLayer()
    this.loop()
  }

  /** Put the overlay layer in the map, under the pins, if it isn't there. */
  private addLayer = (): void => {
    if (this.map.getLayer(PARTICLES_LAYER_ID)) return
    try {
      this.map.addLayer(this.layer, layerBeforeId(this.map, PARTICLES_LAYER_ID))
    } catch {
      // Style still loading; style.load adds it.
    }
  }

  /** Use the field's light-map colours (if it has them) or its usual ones. */
  setLight(light: boolean): void {
    this.light = light
    if (this.field) this.bucketStyles = this.styledBuckets(this.field)
  }

  /** Line-width steps: SIZE_CLASSES with widthByValue, else 1. */
  private sizeClasses(): number {
    return this.style.widthByValue ? SIZE_CLASSES : 1
  }

  /** strokeStyle per (width step, colour, alpha level). */
  private styledBuckets(field: ParticleField): string[] {
    const styles = bucketStyles(this.colorStops(field))
    return Array.from({ length: this.sizeClasses() }, () => styles).flat()
  }

  /** A value's line-width step (ParticleStyle.widthByValue). */
  private sizeClass(value: number): number {
    const w = this.style.widthByValue
    if (!w) return 0
    const t = Math.max(
      0,
      Math.min(1, (value - w.value0) / (w.value1 - w.value0))
    )
    return Math.round(t * (SIZE_CLASSES - 1))
  }

  /** A step's line width in CSS px at zoom size 1. */
  private classWidth(size: number): number {
    const w = this.style.widthByValue
    if (!w) return this.style.lineWidth ?? LINE_WIDTH
    return w.width0 + ((w.width1 - w.width0) * size) / (SIZE_CLASSES - 1)
  }

  /** First bucket of a particle's width step and colour. */
  private bucketBase(p: Particle): number {
    const colors = this.bucketStyles.length / ALPHA_LEVELS / this.sizeClasses()
    return (p.size * colors + p.color) * ALPHA_LEVELS
  }

  private colorStops(field: ParticleField): ColorStop[] {
    return (this.light && field.lightColorStops) || field.colorStops
  }

  setField(field: ParticleField, frame: Uint8Array): void {
    this.field = field
    this.style = field.style ?? STREAK_STYLE
    this.layer.overlay = this.style.overlay ?? null
    this.bucketStyles = this.styledBuckets(field)
    this.buckets = this.bucketStyles.map(() => [])
    this.frame = frame
    this.prevFrame = null
    // Reseed: particles placed before the field arrived may sit where it
    // doesn't allow them.
    this.seed()
  }

  /**
   * Tie particles to something drawn under them (the swell fill): they only
   * live where it shows, and fade with it, so none drift past the coloured
   * water into its fade or onto the coast. Null: everywhere `allows`.
   */
  setVisibility(fn: VisibilityFn | null): void {
    this.visibility = fn
  }

  setFrame(frame: Uint8Array, transitionMs = 0): void {
    if (transitionMs > 0 && this.frame && this.frame !== frame) {
      this.prevFrame = this.frame
      this.blendStart = performance.now()
      this.blendDuration = transitionMs
    } else {
      this.prevFrame = null
    }
    this.frame = frame
  }

  /**
   * Stop animating and hide the particles (e.g. while a sheet covers the
   * map), or bring them back. Resuming reseeds, so the flow restarts fresh
   * for wherever the map is now rather than from stale positions.
   */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return
    this.paused = paused
    if (paused) {
      cancelAnimationFrame(this.raf)
      this.layer.visible = false
      this.map.triggerRepaint()
      return
    }
    this.layer.visible = true
    this.epoch++
    this.seed()
    this.loop()
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    this.map.off('resize', this.resizeHandler)
    this.map.off('movestart', this.moveStartHandler)
    this.map.off('move', this.moveHandler)
    this.map.off('moveend', this.moveEndHandler)
    this.map.off('style.load', this.addLayer)
    if (this.map.getLayer(PARTICLES_LAYER_ID)) {
      this.map.removeLayer(PARTICLES_LAYER_ID)
    }
  }

  /** Size the backing store at device resolution so 1px lines stay crisp. */
  private resize(): void {
    const { clientWidth, clientHeight } = this.map.getContainer()
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    this.width = clientWidth
    this.height = clientHeight
    this.canvas.width = Math.round(clientWidth * dpr)
    this.canvas.height = Math.round(clientHeight * dpr)
    // Draw in CSS px; the transform scales to device px.
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.epoch++
    this.seed()
  }

  private particleTarget(): number {
    const zoom = this.map.getZoom()
    const density =
      Math.min(
        this.style.maxZoomedOutDensity ?? Infinity,
        zoomDensityFactor(zoom)
      ) * byZoom(this.style.densityByZoom, zoom)
    return Math.min(
      MAX_PARTICLES,
      Math.round(
        (this.width * this.height * density) / this.style.pxPerParticle
      )
    )
  }

  private newParticle(): Particle {
    const p: Particle = {
      lon: 0,
      lat: 0,
      age: 0,
      life: 0,
      color: 0,
      size: 0,
      tLon: new Float64Array(TRAIL_POINTS),
      tLat: new Float64Array(TRAIL_POINTS),
      tX: new Float32Array(TRAIL_POINTS),
      tY: new Float32Array(TRAIL_POINTS),
      count: 0,
      head: -1,
      epoch: this.epoch,
      x: 0,
      y: 0,
      xEpoch: this.epoch,
      dx: 0,
      dy: 0,
      shown: 1,
      bright: 1,
      lengthScale: 1,
      tiltCos: 1,
      tiltSin: 0,
    }
    this.respawn(p)
    // Stagger ages at seed so the first wave doesn't die all at once.
    p.age = Math.floor(Math.random() * p.life * 0.5)
    return p
  }

  /**
   * Move a particle to a random point in view, somewhere the field allows,
   * with a fresh, empty tail. When the view has nowhere allowed (all land),
   * the particle stays dead until a later respawn finds a spot.
   */
  private respawn(p: Particle): void {
    let placed = false
    if (this.width > 0 && this.height > 0) {
      for (let i = 0; i < SPAWN_TRIES && !placed; i++) {
        // A random screen point, in an emptier-than-average cell for the
        // first SPARSE_SPAWN_TRIES (falls back to anywhere after).
        const x = Math.random() * this.width
        const y = Math.random() * this.height
        if (i < SPARSE_SPAWN_TRIES && !this.crowd.isSparse(x, y)) continue
        const ll = this.map.unproject([x, y])
        p.lon = ll.lng
        p.lat = ll.lat
        placed = this.canOccupy(p.lon, p.lat)
        // Count it now, so respawns this frame spread out too.
        if (placed) this.crowd.add(x, y)
      }
    }
    p.age = 0
    const { minLifeFrames, maxLifeFrames } = this.style
    p.life = placed
      ? minLifeFrames +
        Math.floor(Math.random() * (maxLifeFrames - minLifeFrames))
      : 0
    p.count = 0
    p.head = -1
    p.epoch = this.epoch
    const pt = this.map.project([p.lon, p.lat])
    p.x = pt.x
    p.y = pt.y
    p.xEpoch = this.epoch
    p.dx = 0
    p.dy = 0
    p.shown = placed ? this.placeAt(p.lon, p.lat) : 0
    p.bright = 1 - Math.random() * (this.style.opacityJitter ?? 0)
    p.lengthScale = 1 + (Math.random() * 2 - 1) * (this.style.lengthJitter ?? 0)
    const tilt =
      ((Math.random() * 2 - 1) * (this.style.angleJitterDeg ?? 0) * Math.PI) /
      180
    p.tiltCos = Math.cos(tilt)
    p.tiltSin = Math.sin(tilt)
  }

  /**
   * Count particles per crowding cell, and start fading out the extras in
   * any overfull cell (where flows converge).
   */
  private thinCrowds(): void {
    this.crowd.reset(this.width, this.height)
    for (const p of this.particles) {
      if (p.life > 0) this.crowd.add(p.x, p.y)
    }
    const { fadeOutFrames } = this.style
    for (const p of this.particles) {
      // Already fading out: leave it be.
      if (p.life - p.age <= fadeOutFrames) continue
      if (!this.crowd.isOverfull(p.x, p.y)) continue
      p.life = p.age + fadeOutFrames
      this.crowd.remove(p.x, p.y)
    }
  }

  private seed(): void {
    const n = this.particleTarget()
    this.particles = Array.from({ length: n }, () => this.newParticle())
  }

  /** 0..1 progress of the current cross-fade (1 = fully on new frame). */
  private blendT(): number {
    if (!this.prevFrame) return 1
    const t = (performance.now() - this.blendStart) / this.blendDuration
    if (t >= 1) {
      this.prevFrame = null
      return 1
    }
    return t
  }

  /** 0..1 per setVisibility; null where it's unset or doesn't know. */
  private visibleAt(lon: number, lat: number): number | null {
    return this.visibility?.(lon, lat) ?? null
  }

  /**
   * Whether a particle may be at a point, and how visible it is there. Where
   * setVisibility knows the answer it decides alone: the fill follows the
   * map's own coastline, which the field's coarse `allows` mask can't, and
   * would wrongly keep particles off a strip of real sea.
   */
  private placeAt(lon: number, lat: number): number {
    const shown = this.visibleAt(lon, lat)
    if (shown !== null) return shown < MIN_VISIBILITY ? 0 : shown
    const allows = this.field?.allows
    return !allows || allows(lon, lat) ? 1 : 0
  }

  /** Somewhere the field has data, allows particles, and they'd show. */
  private canOccupy(lon: number, lat: number): boolean {
    const field = this.field
    if (!field || !this.frame) return true
    if (!this.globe.isNearSide(lon, lat)) return false
    if (this.placeAt(lon, lat) === 0) return false
    return field.sample(this.frame, lon, lat) !== null
  }

  /**
   * Time-blended sample across the cross-fade, if one is running. Null where
   * the current frame has no data; where only the previous frame lacks it,
   * the current frame's value is used as is.
   */
  private sample(lon: number, lat: number, t: number): FieldSample | null {
    const field = this.field
    if (!field || !this.frame) return null
    const s1 = field.sample(this.frame, lon, lat)
    if (!s1 || t >= 1 || !this.prevFrame) return s1
    const s0 = field.sample(this.prevFrame, lon, lat)
    if (!s0) return s1
    return {
      u: s0.u + (s1.u - s0.u) * t,
      v: s0.v + (s1.v - s0.v) * t,
      value: s0.value + (s1.value - s0.value) * t,
    }
  }

  /** Advance one particle by one frame. False if it had to respawn. */
  private advance(p: Particle, dt: number, blend: number): boolean {
    const field = this.field
    const s = this.sample(p.lon, p.lat, blend)
    p.age += 1
    if (!field || !s || p.age > p.life) {
      this.respawn(p)
      return false
    }
    const { u, v } = s
    const speed = Math.hypot(u, v)
    if (speed < field.minSpeed) {
      this.respawn(p)
      return false
    }
    // Last frame's screen position is only comparable if it was projected
    // under the current camera; after a pan/zoom, re-project it first.
    if (p.xEpoch !== this.epoch) {
      const pt = this.map.project([p.lon, p.lat])
      p.x = pt.x
      p.y = pt.y
    }
    const contrast = this.style.speedContrast ?? 1
    const step = contrast === 1 ? dt : dt * Math.pow(speed / 8, contrast - 1)
    const latRad = (p.lat * Math.PI) / 180
    p.lat += (v * step) / 111320
    p.lon += (u * step) / (111320 * Math.max(0.1, Math.cos(latRad)))
    p.lat = Math.max(-89.9, Math.min(89.9, p.lat))
    p.shown = this.globe.isNearSide(p.lon, p.lat)
      ? this.placeAt(p.lon, p.lat)
      : 0
    if (p.shown === 0) {
      this.respawn(p)
      return false
    }
    p.color = colorIndex(field.colorStops, s.value)
    p.size = this.sizeClass(s.value)

    const to = this.map.project([p.lon, p.lat])
    if (
      to.x < -OFFSCREEN_MARGIN_PX ||
      to.y < -OFFSCREEN_MARGIN_PX ||
      to.x > this.width + OFFSCREEN_MARGIN_PX ||
      to.y > this.height + OFFSCREEN_MARGIN_PX
    ) {
      this.respawn(p)
      return false
    }
    const dx = to.x - p.x
    const dy = to.y - p.y
    if (dx * dx + dy * dy > MAX_STEP_PX * MAX_STEP_PX) {
      this.respawn(p)
      return false
    }
    p.xEpoch = this.epoch
    p.dx = dx
    p.dy = dy
    p.x = to.x
    p.y = to.y

    // Store a tail point every TRAIL_STEP frames (crests have no tail).
    if (this.style.shape === 'streak' && p.age % TRAIL_STEP === 0) {
      p.head = (p.head + 1) % TRAIL_POINTS
      p.tLon[p.head] = p.lon
      p.tLat[p.head] = p.lat
      p.tX[p.head] = p.x
      p.tY[p.head] = p.y
      p.count = Math.min(p.count + 1, TRAIL_POINTS)
    }
    return true
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop)
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.width, this.height)
    if (!this.field || !this.frame) return
    this.globe.update()

    const center = this.map.getCenter()
    const metersPerPixel =
      (156543.03 * Math.cos((center.lat * Math.PI) / 180)) /
      Math.pow(2, this.map.getZoom())
    // Seconds of advection per animation frame to hit the target speed.
    this.zoomSize = Math.min(
      this.style.maxZoomSize ?? Infinity,
      Math.max(this.style.minZoomSize ?? 0, zoomSizeFactor(this.map.getZoom()))
    )
    // speedByZoom goes in here, not just into dt, so crest smears (measured
    // against zoomSpeed) keep their length when a layer slows zoomed in.
    const zoomSpeed = (this.zoomSpeed =
      (this.style.slowWhenZoomedOut === false
        ? 1
        : zoomSpeedFactor(this.map.getZoom(), this.style.zoomOutSpeedSlope)) *
      byZoom(this.style.speedByZoom, this.map.getZoom()))
    const dt =
      (TARGET_PX_PER_FRAME_AT_8MS *
        this.style.speedScale *
        zoomSpeed *
        metersPerPixel) /
      8

    const target = this.particleTarget()
    if (this.particles.length > target) this.particles.length = target
    while (this.particles.length < target)
      this.particles.push(this.newParticle())

    this.thinCrowds()

    for (const bucket of this.buckets) bucket.length = 0
    const blend = this.blendT()
    for (const p of this.particles) {
      if (!this.advance(p, dt, blend)) continue
      if (this.style.shape === 'crest') this.collectCrest(p)
      else this.collectTail(p)
    }

    const perClass = this.buckets.length / this.sizeClasses()
    const widthZoom = this.style.keepWidthZoomedOut
      ? Math.max(1, this.zoomSize)
      : this.zoomSize
    // Butt caps on streaks: a tail is many short pieces at different alphas,
    // and round caps overlapping at each join beaded it.
    ctx.lineCap =
      this.style.lineCap ?? (this.style.shape === 'streak' ? 'butt' : 'round')
    for (let b = 0; b < this.buckets.length; b++) {
      const seg = this.buckets[b]
      if (seg.length === 0) continue
      ctx.lineWidth = Math.max(
        MIN_LINE_WIDTH,
        this.classWidth(Math.floor(b / perClass)) * widthZoom
      )
      ctx.strokeStyle = this.bucketStyles[b]
      ctx.beginPath()
      for (let i = 0; i < seg.length; i += 4) {
        ctx.moveTo(seg[i], seg[i + 1])
        ctx.lineTo(seg[i + 2], seg[i + 3])
      }
      ctx.stroke()
    }
    // Show this frame through the GL layer.
    this.map.triggerRepaint()
  }

  /**
   * 0..1 opacity: fade in after spawn, out before death, and with whatever
   * it's drawn over (setVisibility).
   */
  private lifeFade(p: Particle): number {
    return (
      Math.min(
        1,
        p.age / this.style.fadeInFrames,
        (p.life - p.age) / this.style.fadeOutFrames
      ) *
      p.shown *
      p.bright
    )
  }

  /** Queue a crest: a short line across the particle's direction of travel. */
  private collectCrest(p: Particle): void {
    const life = this.lifeFade(p)
    if (life <= 0) return
    const len = Math.hypot(p.dx, p.dy)
    if (len === 0) return
    const w = this.style.widthByValue
    const base =
      w?.crestHalf0 !== undefined && w.crestHalf1 !== undefined
        ? w.crestHalf0 +
          ((w.crestHalf1 - w.crestHalf0) * p.size) / (SIZE_CLASSES - 1)
        : (this.style.crestHalfPx ?? CREST_HALF_PX)
    const half = base * p.lengthScale * this.zoomSize
    // Perpendicular to the step (dx, dy), turned by the particle's tilt.
    const px = -p.dy / len
    const py = p.dx / len
    const hx = (px * p.tiltCos - py * p.tiltSin) * half
    const hy = (px * p.tiltSin + py * p.tiltCos) * half
    const bucket = this.bucketBase(p)
    const smear = this.style.crestSmear
    if (!smear) {
      this.queue(bucket, life, p.x - hx, p.y - hy, p.x + hx, p.y + hy)
      return
    }
    // Measured before the zoomed-out slowdown, so a sea smears the same at
    // every zoom (only zoomSize shrinks it, as the crest).
    const speed = len / this.zoomSpeed
    const ramp = (speed - smear.fromSpeed) / (smear.fullSpeed - smear.fromSpeed)
    const [minPx, maxPx] = smearAtZoom(smear.byZoom, this.map.getZoom())
    const length =
      Math.max(minPx, maxPx * Math.max(0, Math.min(1, ramp))) * this.zoomSize
    if (length < smear.stepPx) {
      this.queue(bucket, life, p.x - hx, p.y - hy, p.x + hx, p.y + hy)
      return
    }
    const steps = Math.round(length / smear.stepPx)
    // Back along the travel from a crisp leading edge, fading to nothing.
    const bx = ((-p.dx / len) * length) / steps
    const by = ((-p.dy / len) * length) / steps
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const ox = bx * k
      const oy = by * k
      this.queue(
        bucket,
        life * Math.pow(1 - t, smear.fadePower),
        p.x - hx + ox,
        p.y - hy + oy,
        p.x + hx + ox,
        p.y + hy + oy
      )
    }
  }

  /** Queue a particle's tail segments into the colour/alpha buckets. */
  private collectTail(p: Particle): void {
    const life = this.lifeFade(p)
    if (life <= 0) return

    // Re-project cached tail points when the camera changed. While moving,
    // only the newest few (and they're the only ones drawn), to bound cost.
    const shown = this.moving ? Math.min(p.count, MOVING_TRAIL_POINTS) : p.count
    if (p.epoch !== this.epoch) {
      for (let k = 0; k < shown; k++) {
        const i = (p.head - k + TRAIL_POINTS) % TRAIL_POINTS
        const pt = this.map.project([p.tLon[i], p.tLat[i]])
        p.tX[i] = pt.x
        p.tY[i] = pt.y
      }
      if (!this.moving) p.epoch = this.epoch
    }

    // Trace back from the head until the tail is `length` long, newest part
    // brightest, fading towards the end.
    const length = this.tailLength(p)
    const colorBase = this.bucketBase(p)
    let prevX = p.x
    let prevY = p.y
    let drawn = 0
    for (let k = 0; k < shown && drawn < length; k++) {
      const i = (p.head - k + TRAIL_POINTS) % TRAIL_POINTS
      const dx = p.tX[i] - prevX
      const dy = p.tY[i] - prevY
      const len2 = dx * dx + dy * dy
      // A long hop between stored points is a wrap, not motion.
      if (len2 > MAX_STEP_PX * MAX_STEP_PX * TRAIL_STEP * TRAIL_STEP) break
      if (len2 === 0) continue
      const len = Math.sqrt(len2)
      const take = Math.min(1, (length - drawn) / len)
      const x = prevX + dx * take
      const y = prevY + dy * take
      this.queueTail(colorBase, life, length, drawn, prevX, prevY, x, y)
      drawn += len * take
      prevX = x
      prevY = y
    }

    // Path too short (slow air, just spawned, camera moving): finish the
    // tail straight back along the flow.
    const stepLen = Math.hypot(p.dx, p.dy)
    if (drawn < length && stepLen > 0) {
      const s = (length - drawn) / stepLen
      this.queueTail(
        colorBase,
        life,
        length,
        drawn,
        prevX,
        prevY,
        prevX - p.dx * s,
        prevY - p.dy * s
      )
    }
  }

  /** How long a particle's tail is drawn, in CSS px. */
  private tailLength(p: Particle): number {
    const { tailFrames, tailMinPx = 0, tailMaxPx = Infinity } = this.style
    if (!tailFrames) return STREAK_LENGTH_PX * this.zoomSize
    const px = Math.hypot(p.dx, p.dy) * tailFrames
    return Math.max(
      tailMinPx * this.zoomSize,
      Math.min(tailMaxPx * this.zoomSize, px)
    )
  }

  /**
   * Queue one stretch of a tail, `from` px behind the head, in short pieces
   * each faded by its distance from the head (TAIL_FADE_POWER).
   */
  private queueTail(
    colorBase: number,
    life: number,
    length: number,
    from: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): void {
    const dx = x1 - x0
    const dy = y1 - y0
    const len = Math.hypot(dx, dy)
    const pieces = Math.max(1, Math.ceil(len / TAIL_PIECE_PX))
    for (let n = 0; n < pieces; n++) {
      const mid = from + ((n + 0.5) / pieces) * len
      const fade = Math.pow(
        Math.max(0, 1 - mid / length),
        this.style.tailFadePower ?? TAIL_FADE_POWER
      )
      this.queue(
        colorBase,
        fade * life,
        x0 + (dx * n) / pieces,
        y0 + (dy * n) / pieces,
        x0 + (dx * (n + 1)) / pieces,
        y0 + (dy * (n + 1)) / pieces
      )
    }
  }

  private queue(
    colorBase: number,
    fade: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): void {
    if (
      (x0 < 0 && x1 < 0) ||
      (y0 < 0 && y1 < 0) ||
      (x0 > this.width && x1 > this.width) ||
      (y0 > this.height && y1 > this.height)
    )
      return
    const level = Math.ceil(fade * ALPHA_LEVELS) - 1
    if (level < 0) return
    this.buckets[colorBase + Math.min(level, ALPHA_LEVELS - 1)].push(
      x0,
      y0,
      x1,
      y1
    )
  }
}
