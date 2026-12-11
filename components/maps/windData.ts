import { CONFIG } from '@/constants/config'
import type { WindFieldMeta } from './fieldContract'
import type { FieldFillStyle } from './fieldFill'
import type { ColorStop, ParticleField, ParticleStyle } from './particleEngine'

/**
 * Client for polvo's wind-field endpoints (see polvo windFieldService).
 * Deliberately fetched from the BROWSER, not a server action: the endpoints
 * are public by design (coarse global weather, nothing user-specific) and
 * carry long cache headers, so the CDN and the browser cache do the work.
 */

export type { WindFieldMeta } from './fieldContract'

const base = (): string => CONFIG.api.urls.polvo

export async function fetchWindMeta(): Promise<WindFieldMeta | null> {
  try {
    // Always checked with the server (a cheap 304 when unchanged): the meta
    // names the field's build, and a stale one would point at stale frames.
    const res = await fetch(`${base()}/api/wind/meta`, { cache: 'no-cache' })
    if (!res.ok) return null
    const body = (await res.json()) as { data?: WindFieldMeta }
    return body.data ?? null
  } catch {
    return null
  }
}

/**
 * One frame of the field build named by `version` (the meta's generatedAt).
 * The version goes in the URL: frames are cached for hours, and a rebuild
 * both changes the data and shifts which time each index holds. Asks for the
 * planar layout (see WindFieldMeta.layout and fetchSwellFrame).
 */
export async function fetchWindFrame(
  index: number,
  version: string
): Promise<Uint8Array | null> {
  try {
    const res = await fetch(
      `${base()}/api/wind/frame/${index}?v=${encodeURIComponent(version)}&layout=planar`
    )
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  } catch {
    return null
  }
}

// The ground is coloured by wind speed (m/s), as on Windy: blue-violet for
// calm, teal by ~10 kt, green through ~20 kt, ochre and brown towards
// 30 kt, then crimson, magenta and violet for gales. Painted over land and
// sea alike (see fieldFill.ts), under the labels.
export const WIND_FILL: FieldFillStyle = {
  // Opaque, so no basemap shows through to tint it.
  opacity: 1,
  clipToWater: false,
  // Over the roads, with only a fine dark coastline traced on top.
  slot: 'middle',
  coastline: { color: 'rgba(20, 24, 40, 0.5)', width: 1.4 },
  // White place names with a faint, soft shadow, as on Windy.
  placeLabels: {
    color: 'rgba(255, 255, 255, 0.95)',
    haloColor: 'rgba(0, 0, 0, 0.35)',
    haloBlur: 1,
  },
  colorStops: [
    [0, 98, 113, 183],
    [1, 57, 97, 159],
    [3, 74, 148, 169],
    [5, 77, 141, 123],
    [7, 83, 165, 83],
    [9, 53, 159, 53],
    [11, 167, 157, 81],
    [13, 159, 127, 58],
    [15, 161, 108, 92],
    [17, 129, 58, 78],
    [19, 175, 80, 136],
    [21, 117, 74, 147],
    [24, 109, 97, 163],
    [27, 68, 105, 141],
    [29, 92, 144, 152],
    [36, 125, 68, 165],
    [46, 231, 215, 215],
  ],
}

// Trails at full strength everywhere, blended into the fill (WIND_STYLE's
// overlay), as swell's marks are: the fill carries the speed, the trails the
// direction and the motion.
const WIND_COLOR_STOPS: ColorStop[] = [[0, 255, 255, 255, 1]]

// Slow, bold, densely packed streaks, matched to Windy side by side. Each is
// ~20 frames of its own motion, never under 10 px (so even a light breeze
// reads as a streak, not a tick) and up to 28 px in a gale; on-screen speed
// goes as speed^0.8 (≈0.35 px/frame at 4 m/s, 0.6 at 8 m/s, 1 at 16 m/s).
// Drawn in overlay, like swell: a lighter shade of the fill under each
// rather than white paint, each a little brighter or fainter than the next
// (opacityJitter), so the dense field shimmers rather than reading as a
// combed sheet.
const WIND_STYLE: ParticleStyle = {
  shape: 'streak',
  speedScale: 0.43,
  speedContrast: 0.8,
  pxPerParticle: 1200,
  minLifeFrames: 1800,
  maxLifeFrames: 3600,
  fadeInFrames: 20,
  fadeOutFrames: 20,
  tailFrames: 20,
  tailMinPx: 10,
  tailMaxPx: 28,
  tailFadePower: 1.5,
  lineWidth: 2.2,
  opacityJitter: 0.4,
  overlay: { strength: 0.35, whiten: 0.26 },
  // One on-screen speed at every zoom, as Windy's. Zoomed out, tails
  // shorten to 75% but keep their width, and there are up to 3× as many, so
  // the continent view is a dense field of short strokes rather than sparse
  // hairs; zoomed in, they grow to 1.2× by zoom 10 and thin out to 14.
  zoom: [
    { at: 4, size: 0.75, width: 1, count: 3, speed: 1 },
    { at: 5, size: 0.75, width: 1, count: 2.92, speed: 1 },
    { at: 5.5, size: 0.75, width: 1, count: 2.37, speed: 1 },
    { at: 6, size: 0.8, width: 1, count: 1.95, speed: 1 },
    { at: 6.5, size: 0.85, width: 1, count: 1.63, speed: 1 },
    { at: 7, size: 0.9, width: 1, count: 1.37, speed: 1 },
    { at: 7.5, size: 0.95, width: 1, count: 1.17, speed: 1 },
    { at: 8, size: 1, width: 1, count: 1, speed: 1 },
    { at: 10, size: 1.2, width: 1.2, count: 0.8, speed: 1 },
    { at: 14, size: 1.2, width: 1.2, count: 0.4, speed: 1 },
  ],
}

// Below this the air is dead (or a land grid point) and a particle would sit
// still forever, so it respawns. Kept very low on purpose: a higher threshold
// evacuates whole light-wind regions — on the old 1° grid, the calm SE corner
// of Biscay rendered as blank ocean with a hard edge at the coast.
const DEAD_AIR_MS = 0.05

/** Cubic B-spline weights for the four samples around fraction t. */
function cubicWeights(t: number, out: Float64Array): void {
  const t2 = t * t
  const t3 = t2 * t
  const s = 1 - t
  out[0] = (s * s * s) / 6
  out[1] = (3 * t3 - 6 * t2 + 4) / 6
  out[2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6
  out[3] = t3 / 6
}

/**
 * The wind field for the particle engine and its fill: u,v (m/s) coloured
 * by speed. Interpolated with a cubic B-spline, which is smooth through
 * curvature (C2) and doesn't pass exactly through the grid points. Chosen
 * when the grid was 1°: bilinear and then Catmull-Rom both left the fill's
 * colour bands kinked along the grid lines, a visible mesh when zoomed in,
 * where Windy's flow organically. At 0.25° the kinks would be finer but
 * still there, and the B-spline's slight smoothing costs nothing visible.
 */
export function createWindField(meta: WindFieldMeta): ParticleField {
  const uScale = (meta.uMax - meta.uMin) / 255
  const vScale = (meta.vMax - meta.vMin) / 255
  const wx = new Float64Array(4)
  const wy = new Float64Array(4)
  // Offset of a point's u byte, and of its v byte from it (see layout).
  const planar = meta.layout === 'planar'
  const stride = planar ? 1 : 2
  const vOffset = planar ? meta.width * meta.height : 1

  return {
    style: WIND_STYLE,
    fill: WIND_FILL,
    colorStops: WIND_COLOR_STOPS,
    spec: { kind: 'wind', meta },
    minSpeed: DEAD_AIR_MS,
    sample(frame, lon, lat) {
      // Wrap longitude into grid space; clamp latitude.
      const x = ((((lon - meta.lon0) % 360) + 360) % 360) / meta.step
      const y = Math.max(
        0,
        Math.min(meta.height - 1.001, (meta.lat0 - lat) / meta.step)
      )
      const x0 = Math.floor(x)
      const y0 = Math.floor(y)
      cubicWeights(x - x0, wx)
      cubicWeights(y - y0, wy)
      let u = 0
      let v = 0
      for (let j = 0; j < 4; j++) {
        const row = Math.max(0, Math.min(meta.height - 1, y0 - 1 + j))
        let ru = 0
        let rv = 0
        for (let i = 0; i < 4; i++) {
          const col = (((x0 - 1 + i) % meta.width) + meta.width) % meta.width
          const p = (row * meta.width + col) * stride
          ru += frame[p] * wx[i]
          rv += frame[p + vOffset] * wx[i]
        }
        u += ru * wy[j]
        v += rv * wy[j]
      }
      // The weights sum to 1, so the byte offset dequantises after the sum.
      u = meta.uMin + u * uScale
      v = meta.vMin + v * vScale
      return { u, v, value: Math.hypot(u, v) }
    },
  }
}
