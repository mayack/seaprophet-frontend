import { CONFIG } from '@/constants/config'
import type { LandMask } from '@/lib/landMask'
import type { ColorStop, ParticleField } from './particleEngine'

/**
 * Client for polvo's swell-field endpoints (see polvo swellFieldService),
 * and the swell field for the particle engine. Fetched from the browser for
 * the same reasons as the wind frames (see windData.ts).
 */

export interface SwellFieldMeta {
  width: number
  height: number
  lon0: number
  lat0: number
  step: number
  /** 4: u, v (unit direction of travel), height, period. */
  bytesPerPoint: number
  /** Height byte meaning "no data" (land, ice). */
  noData: number
  /** Height bytes 0..254 → 0..heightMax (m). */
  heightMax: number
  /** Period bytes 0..254 → 0..periodMax (s). */
  periodMax: number
  /** UTC ISO timestamps, one per 6-hourly frame. */
  times: string[]
  generatedAt: string
}

const base = (): string => CONFIG.api.urls.polvo

export async function fetchSwellMeta(): Promise<SwellFieldMeta | null> {
  try {
    const res = await fetch(`${base()}/api/swell/meta`)
    if (!res.ok) return null
    const body = (await res.json()) as { data?: SwellFieldMeta }
    return body.data ?? null
  } catch {
    return null
  }
}

export async function fetchSwellFrame(
  index: number
): Promise<Uint8Array | null> {
  try {
    const res = await fetch(`${base()}/api/swell/frame/${index}`)
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  } catch {
    return null
  }
}

// Keyed by swell height (m): calm blues through to reds and violets for big
// swell, so it reads differently from the wind ramp at a glance.
const SWELL_COLOR_STOPS: ColorStop[] = [
  [0, 120, 150, 190, 0.8],
  [0.5, 80, 160, 220, 0.85],
  [1, 40, 180, 200, 0.9],
  [1.5, 60, 190, 140, 0.9],
  [2, 150, 200, 70, 0.9],
  [3, 230, 190, 50, 0.95],
  [4, 240, 130, 40, 0.95],
  [6, 220, 60, 60, 1],
  [8, 180, 60, 150, 1],
]

// Deep-water group speed is g·T / 4π ≈ 0.78 m/s per second of period: the
// speed swell energy actually travels at, and conveniently in the same
// range as wind (a 10 s swell moves ~8 m/s), so it animates at a similar pace.
const GROUP_SPEED_PER_SECOND = 0.78

/**
 * The swell field for the particle engine: particles travel with the swell,
 * at its group speed, coloured by height, and stay off land.
 */
export function createSwellField(
  meta: SwellFieldMeta,
  mask: LandMask | null
): ParticleField {
  const stride = meta.bytesPerPoint
  const unit = (b: number): number => (b / 254) * 2 - 1

  return {
    colorStops: SWELL_COLOR_STOPS,
    minSpeed: 0.1,
    allows: mask ? (lon, lat) => !mask.isLand(lon, lat) : undefined,
    sample(frame, lon, lat) {
      let x = (((lon - meta.lon0) % 360) + 360) % 360
      let y = (meta.lat0 - lat) / meta.step
      x /= meta.step
      y = Math.max(0, Math.min(meta.height - 1.001, y))
      const x0 = Math.floor(x)
      const y0 = Math.floor(y)
      const fx = x - x0
      const fy = y - y0
      const x1 = (x0 + 1) % meta.width
      const y1 = Math.min(y0 + 1, meta.height - 1)

      // Bilinear over the corners that have data. Near the coast some don't;
      // re-weighting the rest carries the nearest sea values up to the shore
      // instead of fading them towards zero.
      let weight = 0
      let du = 0
      let dv = 0
      let height = 0
      let period = 0
      const add = (col: number, row: number, w: number): void => {
        if (w <= 0) return
        const p = (row * meta.width + col) * stride
        if (frame[p + 2] === meta.noData) return
        weight += w
        du += unit(frame[p]) * w
        dv += unit(frame[p + 1]) * w
        height += (frame[p + 2] / 254) * meta.heightMax * w
        period += (frame[p + 3] / 254) * meta.periodMax * w
      }
      add(x0, y0, (1 - fx) * (1 - fy))
      add(x1, y0, fx * (1 - fy))
      add(x0, y1, (1 - fx) * fy)
      add(x1, y1, fx * fy)
      if (weight < 1e-6) return null

      // The blended direction vector shrinks where neighbours disagree;
      // renormalise it so only the period sets the speed.
      const len = Math.hypot(du, dv)
      if (len < 1e-6) return { u: 0, v: 0, value: height / weight }
      const speed = (period / weight) * GROUP_SPEED_PER_SECOND
      return {
        u: (du / len) * speed,
        v: (dv / len) * speed,
        value: height / weight,
      }
    },
  }
}
