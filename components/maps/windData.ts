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

// Particle colour by wind speed (m/s).
const WIND_COLOR_STOPS: ColorStop[] = [
  // The swell layer's coding (swellData.ts), in brighter hues so thin lines
  // read on any map: green for light wind up to ~10 kt, yellow by ~16 kt,
  // warming through orange to red for strong wind.
  [0, 90, 200, 110, 0.85],
  [5, 90, 200, 110, 0.9],
  [8, 250, 210, 60, 0.95],
  [15, 230, 60, 50, 1],
  [22, 180, 30, 40, 1],
]

// The same ramp for the light map: the bright green and yellow wash out on
// its grey water and pale land. Fully saturated and opaque instead, at
// about the same lightness, so they stand out by colour, not by darkness;
// the reds too, brighter than the dark map's.
const WIND_LIGHT_COLOR_STOPS: ColorStop[] = [
  [0, 10, 185, 75, 1],
  [5, 10, 185, 75, 1],
  [8, 255, 165, 0, 1],
  [15, 255, 40, 30, 1],
  [22, 235, 0, 55, 1],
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
    lightColorStops: WIND_LIGHT_COLOR_STOPS,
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
