/**
 * How the particle layers scale with zoom, independent of the data: size,
 * count and on-screen speed. All three are 1 at ZOOM_FULL_SPEED.
 *
 * Zoomed out, particles are many, small and slow; zoomed in, fewer and
 * bigger, until size stops growing at ZOOM_SIZE_MAX_AT and only the count
 * keeps thinning out.
 */

/** The zoom at which size, count and speed are all 1. */
const ZOOM_FULL_SPEED = 8

// Size (line width, and a streak's tail length or a crest's length):
// ZOOM_SIZE_MIN at the map's min zoom, 1 at ZOOM_FULL_SPEED, ZOOM_SIZE_MAX
// from ZOOM_SIZE_MAX_AT in; linear between.
const ZOOM_SIZE_MIN = 0.6
const ZOOM_SIZE_MIN_AT = 4
const ZOOM_SIZE_MAX = 1.2
const ZOOM_SIZE_MAX_AT = 10

// Count: size^-DENSITY_EXPONENT up to ZOOM_FULL_SPEED (~4.6× at zoom 4),
// then thinning linearly to ZOOM_DENSITY_MIN by ZOOM_DENSITY_MIN_AT while
// size holds.
const DENSITY_EXPONENT = 3
const ZOOM_DENSITY_MIN = 0.4
const ZOOM_DENSITY_MIN_AT = 14

// Speed: zoomed out, a constant on-screen speed means each frame covers huge
// real distances and the flow races across the map. Below ZOOM_FULL_SPEED it
// halves every 1/ZOOM_SPEED_SLOPE zoom levels (≈35% at zoom 6, ≈12% at
// zoom 4), never under ZOOM_SPEED_MIN.
const ZOOM_SPEED_SLOPE = 0.75
const ZOOM_SPEED_MIN = 0.1

/** Particle size multiplier for a zoom level. */
export function zoomSizeFactor(zoom: number): number {
  if (zoom <= ZOOM_FULL_SPEED) {
    const t = (ZOOM_FULL_SPEED - zoom) / (ZOOM_FULL_SPEED - ZOOM_SIZE_MIN_AT)
    return 1 - (1 - ZOOM_SIZE_MIN) * Math.min(1, t)
  }
  const t = (zoom - ZOOM_FULL_SPEED) / (ZOOM_SIZE_MAX_AT - ZOOM_FULL_SPEED)
  return 1 + (ZOOM_SIZE_MAX - 1) * Math.min(1, t)
}

/** Particle count multiplier for a zoom level. */
export function zoomDensityFactor(zoom: number): number {
  if (zoom <= ZOOM_FULL_SPEED) {
    return Math.pow(zoomSizeFactor(zoom), -DENSITY_EXPONENT)
  }
  const t = (zoom - ZOOM_FULL_SPEED) / (ZOOM_DENSITY_MIN_AT - ZOOM_FULL_SPEED)
  return 1 - (1 - ZOOM_DENSITY_MIN) * Math.min(1, t)
}

/**
 * On-screen speed multiplier for a zoom level (1 from ZOOM_FULL_SPEED in).
 * `slope` overrides ZOOM_SPEED_SLOPE: lower slows down less zoomed out.
 */
export function zoomSpeedFactor(
  zoom: number,
  slope: number = ZOOM_SPEED_SLOPE
): number {
  if (zoom >= ZOOM_FULL_SPEED) return 1
  return Math.max(ZOOM_SPEED_MIN, Math.pow(2, (zoom - ZOOM_FULL_SPEED) * slope))
}

/** A [zoom, factor] stops multiplier at `zoom` (1 without stops). */
export function byZoom(
  stops: [number, number][] | undefined,
  zoom: number
): number {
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

/** [minPx, maxPx] at `zoom` from [zoom, minPx, maxPx] stops, highest first. */
export function smearAtZoom(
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
