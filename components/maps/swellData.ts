import { CONFIG } from '@/constants/config'
import type { LandMask } from '@/lib/landMask'
import type { FieldFillStyle } from './fieldFill'
import type { ColorStop, ParticleField, ParticleStyle } from './particleEngine'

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

// The water itself is coloured by swell height (see fieldFill.ts): green
// up to neutral swell (0.75 m), turning yellow by 1.5 m, then warming
// through orange to red for big swell. Shown on the mono map (see
// MapNavigator), so it's the only colour.
//
// Drawn solid, in muted colours (each the bright hue half-mixed with dark
// grey). A see-through layer took on the map's own sea, which the basemap
// shades differently by zoom, so the colours shifted as you zoomed.
const SWELL_FILL: FieldFillStyle = {
  opacity: 1,
  colorStops: [
    [0, 48, 110, 64],
    [0.75, 48, 110, 64],
    [1.5, 143, 125, 49],
    [6, 128, 40, 39],
    [9, 98, 30, 34],
  ],
}

// The crests are a white texture over that fill, the same everywhere: the
// fill carries the height, and their size follows only the zoom.
const SWELL_COLOR_STOPS: ColorStop[] = [[0, 255, 255, 255, 0.6]]

// Deep-water group speed is g·T / 4π ≈ 0.78 m/s per second of period: the
// speed swell energy actually travels at. Longer-period swell moves faster.
const GROUP_SPEED_PER_SECOND = 0.78

// Many short crests across the swell, drifting slowly so it reads as sea
// rather than air. A 10 s swell (~8 m/s) drifts at ~2.1 px/s at zoom 8 and
// in (slower zoomed out, see particleZoom.ts).
//
// Same approach as the wind streaks: crests live long (10–20 s) and fade
// slowly, so the sea doesn't twinkle; crowding is thinned and gaps refilled
// by the engine (see CrowdGrid), which also covers swell bunching up along
// coasts. speedContrast widens the period's effect on speed, so long-period
// groundswell visibly outruns short wind swell (16 s vs 8 s: ~2.8× rather
// than 2×).
const SWELL_STYLE: ParticleStyle = {
  shape: 'crest',
  speedScale: 0.025,
  speedContrast: 1.5,
  pxPerParticle: 1400,
  minLifeFrames: 600,
  maxLifeFrames: 1200,
  fadeInFrames: 60,
  fadeOutFrames: 60,
}

/**
 * The swell field, all from the forecast: the water coloured by height;
 * crests across the direction of travel, drifting at a scaled-down group
 * speed set by the period; kept off land.
 */
export function createSwellField(
  meta: SwellFieldMeta,
  mask: LandMask | null
): ParticleField {
  const stride = meta.bytesPerPoint
  const unit = (b: number): number => (b / 254) * 2 - 1

  return {
    style: SWELL_STYLE,
    fill: SWELL_FILL,
    colorStops: SWELL_COLOR_STOPS,
    minSpeed: 0.1,
    allows: mask ? (lon, lat) => !mask.isLand(lon, lat) : undefined,
    coverage: mask ? (lon, lat) => 1 - mask.landFraction(lon, lat) : undefined,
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
