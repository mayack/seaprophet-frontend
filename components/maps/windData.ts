import { CONFIG } from '@/constants/config'
import type { ColorStop, ParticleField } from './particleEngine'

/**
 * Client for polvo's wind-field endpoints (see polvo windFieldService).
 * Deliberately fetched from the BROWSER, not a server action: the endpoints
 * are public by design (coarse global weather, nothing user-specific) and
 * carry long cache headers, so the CDN and the browser cache do the work.
 */

export interface WindFieldMeta {
  width: number
  height: number
  lon0: number
  lat0: number
  step: number
  uMin: number
  uMax: number
  vMin: number
  vMax: number
  /** UTC ISO timestamps, one per 3-hourly frame. */
  times: string[]
  generatedAt: string
}

const base = (): string => CONFIG.api.urls.polvo

export async function fetchWindMeta(): Promise<WindFieldMeta | null> {
  try {
    const res = await fetch(`${base()}/api/wind/meta`)
    if (!res.ok) return null
    const body = (await res.json()) as { data?: WindFieldMeta }
    return body.data ?? null
  } catch {
    return null
  }
}

export async function fetchWindFrame(
  index: number
): Promise<Uint8Array | null> {
  try {
    const res = await fetch(`${base()}/api/wind/frame/${index}`)
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  } catch {
    return null
  }
}

// Same hue progression as the Windy/Mapbox ramp, keyed by speed (m/s).
const WIND_COLOR_STOPS: ColorStop[] = [
  [0, 134, 163, 171, 0.85],
  [4, 110, 143, 208, 0.9],
  [7, 15, 147, 167, 0.9],
  [10, 57, 163, 57, 0.9],
  [13, 194, 134, 62, 0.95],
  [16, 200, 66, 13, 0.95],
  [20, 210, 0, 50, 1],
  [24, 175, 80, 136, 1],
  [28, 117, 74, 147, 1],
]

// Below this the air is dead (or a land grid point) and a particle would sit
// still forever, so it respawns. Kept very low on purpose: the source field is
// 1°, and a higher threshold evacuates whole light-wind regions — the calm SE
// corner of Biscay used to render as blank ocean with a hard edge at the coast.
const DEAD_AIR_MS = 0.05

/** The wind field for the particle engine: bilinear u,v (m/s), coloured by speed. */
export function createWindField(meta: WindFieldMeta): ParticleField {
  const dq = (b: number, min: number, max: number): number =>
    min + (b / 255) * (max - min)

  return {
    colorStops: WIND_COLOR_STOPS,
    minSpeed: DEAD_AIR_MS,
    sample(frame, lon, lat) {
      // Wrap longitude into grid space; clamp latitude.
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
      const at = (col: number, row: number): [number, number] => {
        const p = (row * meta.width + col) * 2
        return [
          dq(frame[p], meta.uMin, meta.uMax),
          dq(frame[p + 1], meta.vMin, meta.vMax),
        ]
      }
      const [u00, v00] = at(x0, y0)
      const [u10, v10] = at(x1, y0)
      const [u01, v01] = at(x0, y1)
      const [u11, v11] = at(x1, y1)
      const u =
        (u00 * (1 - fx) + u10 * fx) * (1 - fy) +
        (u01 * (1 - fx) + u11 * fx) * fy
      const v =
        (v00 * (1 - fx) + v10 * fx) * (1 - fy) +
        (v01 * (1 - fx) + v11 * fx) * fy
      return { u, v, value: Math.hypot(u, v) }
    },
  }
}
