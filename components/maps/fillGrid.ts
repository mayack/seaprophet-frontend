import type { FieldSample } from './particleEngine'

/**
 * The fill's coarse grid (see fieldFill.ts): a colour per cell from the
 * field, and where the land mask puts the sea. Pure, so it runs in the fill
 * worker (fillWorker.ts) or, without one, on the main thread.
 */

/**
 * Fill ramp entry: [value, r, g, b] or [value, r, g, b, alpha] (alpha 0..1,
 * default 1). Colour and alpha blend smoothly between stops.
 */
export type FillStop =
  | [number, number, number, number]
  | [number, number, number, number, number]

/** An area of the map in longitude and normalised Web Mercator y. */
export interface Extent {
  west: number
  east: number
  /** Normalised Web Mercator y (0 = north edge, 1 = south edge). */
  yNorth: number
  ySouth: number
}

/** What the grid needs of a field (a ParticleField). */
export interface SampledField {
  sample(frame: Uint8Array, lon: number, lat: number): FieldSample | null
  allows?: (lon: number, lat: number) => boolean
  coverage?: (lon: number, lat: number) => number
}

/** The field's values on the fill's coarse grid. */
export interface FillValues {
  w: number
  h: number
  /** Value per cell; NaN where the field has no data. */
  values: Float32Array
  /** 1 where the land mask puts the sea (all 0 when not clipping). */
  maskSea: Uint8Array
}

export interface FillGrid {
  w: number
  h: number
  /** Colour per cell, dithered; clear where the field has no data. */
  rgba: Uint8ClampedArray
  /** 1 where the land mask puts the sea (all 0 when not clipping). */
  maskSea: Uint8Array
}

// Grid budget: every cell is a field sample (~50 ms for the full budget).
// 500 across reach the 0.25° data's own spacing once the painted area is
// under ~125° wide (about zoom 3.5); wider, the screen itself is ~0.25° a
// pixel, so a finer grid wouldn't show.
const MAX_PIXELS = 250_000
const MAX_SIDE = 1024

// Colour table entries across the ramp: 256 stepped visibly at the low end,
// where the wind ramp changes colour fastest.
export const LUT_SIZE = 4096

export function mercatorY(lat: number): number {
  const rad = (lat * Math.PI) / 180
  return (1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2
}

export function latFromMercatorY(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
}

/**
 * RGBA lookup, LUT_SIZE entries spanning 0..the last stop's value, unrounded
 * so the grid can dither.
 */
export function buildLut(stops: FillStop[]): Float32Array {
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

/** The grid's size for `ext`: within the budget, cells about square. */
export function gridSize(ext: Extent): { w: number; h: number } {
  const aspect = (ext.east - ext.west) / 360 / (ext.ySouth - ext.yNorth)
  const w = Math.max(
    1,
    Math.min(MAX_SIDE, Math.round(Math.sqrt(MAX_PIXELS * aspect)))
  )
  const h = Math.max(1, Math.min(MAX_SIDE, Math.round(MAX_PIXELS / w)))
  return { w, h }
}

/** Samples `frame` at each cell centre of `ext`'s grid. */
export function sampleFillGrid(
  field: SampledField,
  frame: Uint8Array,
  ext: Extent,
  stops: FillStop[],
  clips: boolean,
  lut: Float32Array = buildLut(stops),
  random: () => number = Math.random
): FillGrid {
  const grid = sampleFillValues(field, frame, ext, clips)
  return {
    w: grid.w,
    h: grid.h,
    rgba: colourValues(grid.values, stops, lut, random),
    maskSea: grid.maskSea,
  }
}

/** The field's value at each cell centre of the grid for `ext`. */
export function sampleFillValues(
  field: SampledField,
  frame: Uint8Array,
  ext: Extent,
  clips: boolean
): FillValues {
  const { w, h } = gridSize(ext)
  const lonStep = (ext.east - ext.west) / w
  const yStep = (ext.ySouth - ext.yNorth) / h
  const values = new Float32Array(w * h).fill(NaN)
  const maskSea = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) {
    const lat = latFromMercatorY(ext.yNorth + (j + 0.5) * yStep)
    for (let i = 0; i < w; i++) {
      const lon = ext.west + (i + 0.5) * lonStep
      const k = j * w + i
      if (clips) {
        maskSea[k] = field.coverage
          ? field.coverage(lon, lat) >= 0.5
            ? 1
            : 0
          : !field.allows || field.allows(lon, lat)
            ? 1
            : 0
      }
      const s = field.sample(frame, lon, lat)
      if (s) values[k] = s.value
    }
  }
  return { w, h, values, maskSea }
}

/**
 * Values `t` of the way from `from` to `to`, cell by cell. Where only one
 * side has data, the cell takes it for the half of the way nearer to it.
 */
export function blendValues(
  from: Float32Array,
  to: Float32Array,
  t: number
): Float32Array {
  const out = new Float32Array(to.length)
  for (let k = 0; k < out.length; k++) {
    const a = from[k]
    const b = to[k]
    if (a === a && b === b) out[k] = a + (b - a) * t
    else out[k] = t < 0.5 ? a : b
  }
  return out
}

/** Colour per cell from the ramp, dithered; clear where a value is NaN. */
export function colourValues(
  values: Float32Array,
  stops: FillStop[],
  lut: Float32Array,
  random: () => number = Math.random
): Uint8ClampedArray {
  const lutScale = (LUT_SIZE - 1) / stops[stops.length - 1][0]
  const rgba = new Uint8ClampedArray(values.length * 4)
  for (let k = 0; k < values.length; k++) {
    const value = values[k]
    if (value !== value) continue
    const l = Math.min(LUT_SIZE - 1, Math.round(value * lutScale)) * 4
    // Dither by up to half a level (the store rounds to the nearest), so
    // long, gentle gradients don't break into 8-bit bands.
    const d = random() - 0.5
    rgba[k * 4] = lut[l] + d
    rgba[k * 4 + 1] = lut[l + 1] + d
    rgba[k * 4 + 2] = lut[l + 2] + d
    rgba[k * 4 + 3] = lut[l + 3]
  }
  return rgba
}

/**
 * Raster opacities for two stacked layers part-way (`t`, 0..1) through a
 * cross-fade from `outgoing` to `incoming`, both shown at `opacity` alone.
 * Fading one in while the other fades out lets the map through mid-way
 * (two layers at 50% cover 75%); instead the top layer takes its share,
 * t·opacity, and the bottom one makes the cover up to `opacity` throughout,
 * so the colour moves from one frame to the next without a dip.
 */
export function crossFadeOpacities(
  t: number,
  opacity: number,
  incomingOnTop: boolean
): { incoming: number; outgoing: number } {
  const s = Math.max(0, Math.min(1, t))
  const topShare = incomingOnTop ? s : 1 - s
  const top = topShare * opacity
  // Under a fully opaque top layer the bottom one can't be seen: keep it
  // where it is about to be (shown if it's taking over, else hidden).
  const rest = 1 - top
  const bottom =
    rest < 1e-6
      ? topShare < 1
        ? 1
        : 0
      : Math.min(1, ((1 - topShare) * opacity) / rest)
  return incomingOnTop
    ? { incoming: top, outgoing: bottom }
    : { incoming: bottom, outgoing: top }
}
