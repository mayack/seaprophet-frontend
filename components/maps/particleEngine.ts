import type mapboxgl from 'mapbox-gl'
import type { FieldFillStyle } from './fieldFill'

/**
 * Windy-style animated particles as a Canvas2D overlay, for any flow field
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

const LINE_WIDTH = 1.1
// Crests: half-length of the line across the direction of travel. Kept
// straight: bowing the middle forward made a chevron, which read as birds
// or planes flying rather than waves.
const CREST_HALF_PX = 3
// Tail: one stored position every TRAIL_STEP frames, TRAIL_POINTS of them, so
// a tail spans ~TRAIL_POINTS × TRAIL_STEP frames of travel (about as long as
// the old fading trails looked).
const TRAIL_POINTS = 10
const TRAIL_STEP = 2
// While the camera is moving, every frame would re-project every tail point.
// Only the newest few are re-projected and drawn then; the full tail comes
// back on the first frame after the move.
const MOVING_TRAIL_POINTS = 3
// Alpha is quantised into this many levels to batch strokes.
const ALPHA_LEVELS = 6
// Target on-screen speed: a fresh ~8 m/s breeze moves ~1.4 px/frame. The
// geographic step per frame is derived from this against the current
// meters-per-pixel, so motion feels equally alive at every zoom.
const TARGET_PX_PER_FRAME_AT_8MS = 1.4
// Random tries to place a respawning particle somewhere the field allows
// (e.g. on water) before giving up for this frame.
const SPAWN_TRIES = 10
// A 1 m/s particle advances 0.18 px/frame, so an honest tail in calm air is
// a couple of pixels long and invisible against a dark basemap. Tails shorter
// than this are drawn as a dash of this length along the flow; the colour
// ramp still reports the true speed.
const MIN_TAIL_PX = 2
// A single frame's step longer than this is a wrap (antimeridian, globe
// horizon), not motion: respawn rather than draw a line across the screen.
const MAX_STEP_PX = 20
const MAX_PARTICLES = 6000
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
  /** On-screen speed relative to the wind's (1 = 8 m/s → 1.4 px/frame). */
  speedScale: number
  /** One particle per this many CSS px² of canvas. */
  pxPerParticle: number
  /** Lifetime in frames, randomised per particle so respawns don't pulse. */
  minLifeFrames: number
  maxLifeFrames: number
  /** Fade in after spawning and out before dying, so neither pops. */
  fadeInFrames: number
  fadeOutFrames: number
}

/** The wind look, and the default: ≈260 streaks on a 1440×900 viewport. */
const STREAK_STYLE: ParticleStyle = {
  shape: 'streak',
  speedScale: 1,
  pxPerParticle: 5000,
  minLifeFrames: 60,
  maxLifeFrames: 120,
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
}

/**
 * How visible a point is, 0..1, or null where it isn't known (e.g. outside
 * the area the fill last painted).
 */
export type VisibilityFn = (lon: number, lat: number) => number | null

export class ParticleEngine {
  private map: mapboxgl.Map
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private field: ParticleField | null = null
  private style: ParticleStyle = STREAK_STYLE
  private bucketStyles: string[] = []
  private frame: Uint8Array | null = null
  private visibility: VisibilityFn | null = null
  // Cross-fade state: while blending, samples lerp prevFrame -> frame so a
  // timeline step reshapes the flow smoothly instead of snapping.
  private prevFrame: Uint8Array | null = null
  private blendStart = 0
  private blendDuration = 0
  private particles: Particle[] = []
  private raf = 0
  private width = 0 // CSS px
  private height = 0
  // Bumped on every camera change; cached tail projections from an older
  // epoch are stale.
  private epoch = 0
  private moving = false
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
    this.canvas = document.createElement('canvas')
    // No z-index: appended last inside the map container it paints above the
    // GL canvas by DOM order, while the app's positioned UI overlays (buttons,
    // scrubber pill), which come later in the DOM, still paint above it.
    this.canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;'
    map.getContainer().appendChild(this.canvas)
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('2d canvas unavailable')
    this.ctx = ctx
    this.resize()
    map.on('resize', this.resizeHandler)
    map.on('movestart', this.moveStartHandler)
    map.on('move', this.moveHandler)
    map.on('moveend', this.moveEndHandler)
    this.loop()
  }

  setField(field: ParticleField, frame: Uint8Array): void {
    this.field = field
    this.style = field.style ?? STREAK_STYLE
    this.bucketStyles = bucketStyles(field.colorStops)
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

  destroy(): void {
    cancelAnimationFrame(this.raf)
    this.map.off('resize', this.resizeHandler)
    this.map.off('movestart', this.moveStartHandler)
    this.map.off('move', this.moveHandler)
    this.map.off('moveend', this.moveEndHandler)
    this.canvas.remove()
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
    return Math.min(
      MAX_PARTICLES,
      Math.round((this.width * this.height) / this.style.pxPerParticle)
    )
  }

  private newParticle(): Particle {
    const p: Particle = {
      lon: 0,
      lat: 0,
      age: 0,
      life: 0,
      color: 0,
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
    const bounds = this.map.getBounds()
    let placed = false
    if (bounds) {
      const sw = bounds.getSouthWest()
      const ne = bounds.getNorthEast()
      for (let i = 0; i < SPAWN_TRIES && !placed; i++) {
        p.lon = sw.lng + Math.random() * (ne.lng - sw.lng)
        p.lat = sw.lat + Math.random() * (ne.lat - sw.lat)
        placed = this.canOccupy(p.lon, p.lat)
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
    const latRad = (p.lat * Math.PI) / 180
    p.lat += (v * dt) / 111320
    p.lon += (u * dt) / (111320 * Math.max(0.1, Math.cos(latRad)))
    p.lat = Math.max(-89.9, Math.min(89.9, p.lat))
    p.shown = this.placeAt(p.lon, p.lat)
    if (p.shown === 0) {
      this.respawn(p)
      return false
    }
    p.color = colorIndex(field.colorStops, s.value)

    const to = this.map.project([p.lon, p.lat])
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

    const center = this.map.getCenter()
    const metersPerPixel =
      (156543.03 * Math.cos((center.lat * Math.PI) / 180)) /
      Math.pow(2, this.map.getZoom())
    // Seconds of advection per animation frame to hit the target speed.
    const dt =
      (TARGET_PX_PER_FRAME_AT_8MS * this.style.speedScale * metersPerPixel) / 8

    const target = this.particleTarget()
    if (this.particles.length > target) this.particles.length = target
    while (this.particles.length < target)
      this.particles.push(this.newParticle())

    for (const bucket of this.buckets) bucket.length = 0
    const blend = this.blendT()
    for (const p of this.particles) {
      if (!this.advance(p, dt, blend)) continue
      if (this.style.shape === 'crest') this.collectCrest(p)
      else this.collectTail(p)
    }

    ctx.lineWidth = LINE_WIDTH
    ctx.lineCap = 'round'
    for (let b = 0; b < this.buckets.length; b++) {
      const seg = this.buckets[b]
      if (seg.length === 0) continue
      ctx.strokeStyle = this.bucketStyles[b]
      ctx.beginPath()
      for (let i = 0; i < seg.length; i += 4) {
        ctx.moveTo(seg[i], seg[i + 1])
        ctx.lineTo(seg[i + 2], seg[i + 3])
      }
      ctx.stroke()
    }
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
      ) * p.shown
    )
  }

  /** Queue a crest: a short line across the particle's direction of travel. */
  private collectCrest(p: Particle): void {
    const life = this.lifeFade(p)
    if (life <= 0) return
    const len = Math.hypot(p.dx, p.dy)
    if (len === 0) return
    // Perpendicular to the step (dx, dy).
    const hx = (-p.dy / len) * CREST_HALF_PX
    const hy = (p.dx / len) * CREST_HALF_PX
    this.queue(
      p.color * ALPHA_LEVELS,
      life,
      p.x - hx,
      p.y - hy,
      p.x + hx,
      p.y + hy
    )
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

    const segments = shown // head→newest stored, then between stored points
    const colorBase = p.color * ALPHA_LEVELS
    let prevX = p.x
    let prevY = p.y
    let tailLen = 0
    for (let k = 0; k < shown; k++) {
      const i = (p.head - k + TRAIL_POINTS) % TRAIL_POINTS
      const x = p.tX[i]
      const y = p.tY[i]
      const dx = x - prevX
      const dy = y - prevY
      const len2 = dx * dx + dy * dy
      // A long hop between stored points is a wrap, not motion.
      if (len2 > MAX_STEP_PX * MAX_STEP_PX * TRAIL_STEP * TRAIL_STEP) break
      if (len2 > 0) {
        tailLen += Math.sqrt(len2)
        // Newest segment brightest, fading towards the end of the tail.
        const fade = (1 - k / (segments + 1)) * life
        this.queue(colorBase, fade, prevX, prevY, x, y)
      }
      prevX = x
      prevY = y
    }

    // Slow flow (calm air): an honest tail is too short to see, so draw a
    // dash along the flow instead.
    if (tailLen < MIN_TAIL_PX) {
      const stepLen = Math.hypot(p.dx, p.dy)
      if (stepLen > 0) {
        const s = MIN_TAIL_PX / stepLen
        this.queue(colorBase, life, p.x, p.y, p.x - p.dx * s, p.y - p.dy * s)
      }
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
