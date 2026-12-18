import { CONFIG } from '@/constants/config'
import type { LandMask } from '@/lib/landMask'
import type { SwellFieldMeta } from './fieldContract'
import type { FieldFillStyle } from './fieldFill'
import type { ColorStop, ParticleField, ParticleStyle } from './particleEngine'

/**
 * Client for polvo's swell-field endpoints (see polvo swellFieldService),
 * and the swell field for the particle engine. Fetched from the browser for
 * the same reasons as the wind frames (see windData.ts).
 */

export type { SwellFieldMeta } from './fieldContract'

const base = (): string => CONFIG.api.urls.polvo

export async function fetchSwellMeta(): Promise<SwellFieldMeta | null> {
  try {
    // Always checked with the server (a cheap 304 when unchanged): the meta
    // names the field's build, and a stale one would point at stale frames.
    const res = await fetch(`${base()}/api/swell/meta`, { cache: 'no-cache' })
    if (!res.ok) return null
    const body = (await res.json()) as { data?: SwellFieldMeta }
    return body.data ?? null
  } catch {
    return null
  }
}

/**
 * One frame of the field build named by `version` (the meta's generatedAt).
 * The version goes in the URL: frames are cached for hours, and a rebuild
 * both changes the data and shifts which time each index holds. Asks for the
 * planar layout, which polvo sends pre-compressed; one that predates it
 * ignores the ask, and its meta says so (see SwellFieldMeta.layout).
 */
export async function fetchSwellFrame(
  index: number,
  version: string
): Promise<Uint8Array | null> {
  try {
    const res = await fetch(
      `${base()}/api/swell/frame/${index}?v=${encodeURIComponent(version)}&layout=planar`
    )
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  } catch {
    return null
  }
}

// The water is coloured by total wave height, swell and wind sea combined
// (polvo's field; drawn by fieldFill.ts), as Windy's waves
// layer does: teal for small seas, through azure and blue by 2 m,
// violet and magenta for big seas, pink past 6 m. The same on the light
// and dark map.
export const SWELL_FILL: FieldFillStyle = {
  // Our own place names, so the basemap's sea and ocean names go (the fill
  // says what the sea is doing; "Alboran Sea" over it said nothing), as on
  // the wind layer. The land isn't coloured here, so they keep the map's
  // own look: dark on the light map, light on the dark one.
  placeLabels: {
    color: 'rgba(70, 74, 84, 0.95)',
    haloColor: 'rgba(255, 255, 255, 0.9)',
    haloBlur: 0.5,
    dark: {
      color: 'rgba(225, 229, 236, 0.95)',
      haloColor: 'rgba(0, 0, 0, 0.45)',
      haloBlur: 1,
    },
  },
  colorStops: [
    [0, 64, 162, 196],
    [0.5, 34, 134, 180],
    [1, 38, 118, 186],
    [1.5, 50, 88, 196],
    [2, 70, 68, 200],
    [3, 140, 64, 204],
    [4, 196, 74, 200],
    [5, 214, 72, 160],
    [6, 200, 60, 104],
    [9, 230, 148, 180],
  ],
}

// Marks at full strength everywhere, blended into the fill (SWELL_STYLE's
// overlay): the fill carries the height, the marks the direction and the
// movement.
const SWELL_COLOR_STOPS: ColorStop[] = [[0, 255, 255, 255, 1]]

// Speed follows the waves' period and height, gently: × √(period / 9 s)
// and × √(height / 1.5 m). Deep-water group speed grows with the period
// itself, but read that literally and a short Mediterranean sea (≈4 s)
// crawled at a fifth of Atlantic swell's pace, where on Windy it moves at
// about half. GROUP_SPEED_REF is the group speed of a 9 s swell (g·T / 4π),
// the field's typical mean period. Height keeps small seas creeping and
// big ones moving on, within HEIGHT_SPEED_MIN..MAX.
const PERIOD_REF_S = 9
const GROUP_SPEED_REF = 0.78 * PERIOD_REF_S
const HEIGHT_SPEED_REF_M = 1.5
const HEIGHT_SPEED_MIN = 0.35
const HEIGHT_SPEED_MAX = 1.8

// Short crest marks across the direction of travel, matched to Windy's
// waves side by side (its marks are ≈8.5 × 5.5 screenshot px, long side
// along the crest, at every zoom; its zoom reads ≈0.34 above ours):
// - crests ≈4 px long at 0.5 m up to ≈5.4 px from 2.5 m, ±30% at random so
//   they don't read as hatching, 1.3-1.7 px thick;
// - each smeared 1.5-4 px back along its travel by speed, fading steeply
//   from a crisp leading edge (crestSmear), no blur;
// - one per 420 px², living 2.5-6 s and fading in and out, so they stay
//   spread over the sea instead of drifting into streams;
// - drawn in overlay, a lighter shade of the fill under each rather than
//   white paint, each a little brighter or fainter (opacityJitter);
// - drifting ≈0.1 px/frame for a 9 s, 1.5 m sea (see the speed notes
//   above); the zoom table sets how that and the rest change with zoom.
const SWELL_STYLE: ParticleStyle = {
  shape: 'crest',
  speedScale: 0.09,
  pxPerParticle: 420,
  minLifeFrames: 150,
  maxLifeFrames: 360,
  fadeInFrames: 40,
  fadeOutFrames: 40,
  widthByValue: {
    value0: 0.5,
    value1: 2.5,
    width0: 1.3,
    width1: 1.7,
    crestHalf0: 2,
    crestHalf1: 2.7,
  },
  crestSmear: {
    fromSpeed: 0.12,
    fullSpeed: 0.24,
    stepPx: 1,
    // Steep, so the trail runs from the crest's colour to transparent, as
    // Windy's: the copies overlap (stepPx under the stroke width) and add up,
    // so a flatter fade (0.6-0.8) filled in as a solid block.
    fadePower: 2,
  },
  lengthJitter: 0.3,
  opacityJitter: 0.5,
  overlay: { strength: 0.5, whiten: 0.42 },
  // Matched to Windy's waves by screenshot (see the notes above): one mark
  // size from zoom 8 in; zoomed out 80% the size at full width, up to 2.5×
  // as many, slower and with shorter trails; zoomed in, fewer and slower.
  zoom: [
    { at: 4, size: 0.8, width: 1, count: 2.5, speed: 0.29, smear: [1, 2] },
    { at: 5, size: 0.8, width: 1, count: 2.5, speed: 0.39, smear: [1.2, 2.5] },
    {
      at: 5.5,
      size: 0.8,
      width: 1,
      count: 2.37,
      speed: 0.46,
      smear: [1.35, 3],
    },
    { at: 6, size: 0.8, width: 1, count: 1.95, speed: 0.54, smear: [1.5, 3.5] },
    {
      at: 6.5,
      size: 0.85,
      width: 1,
      count: 1.63,
      speed: 0.63,
      smear: [1.67, 3.67],
    },
    {
      at: 7,
      size: 0.9,
      width: 1,
      count: 1.37,
      speed: 0.73,
      smear: [1.83, 3.83],
    },
    { at: 7.5, size: 0.95, width: 1, count: 1.17, speed: 0.86, smear: [2, 4] },
    { at: 8, size: 1, width: 1, count: 1, speed: 1, smear: [1.75, 4] },
    { at: 8.5, size: 1, width: 1, count: 0.87, speed: 1, smear: [1.5, 4] },
    { at: 9.5, size: 1, width: 1, count: 0.64, speed: 0.84, smear: [1.5, 4] },
    { at: 11, size: 1, width: 1, count: 0.52, speed: 0.6, smear: [1.5, 4] },
    { at: 13.5, size: 1, width: 1, count: 0.34, speed: 0.51, smear: [1.5, 4] },
    { at: 14, size: 1, width: 1, count: 0.28, speed: 0.49, smear: [1.5, 4] },
    { at: 15, size: 1, width: 1, count: 0.23, speed: 0.45, smear: [1.5, 4] },
    { at: 15.5, size: 1, width: 1, count: 0.2, speed: 0.45, smear: [1.5, 4] },
  ],
}

/**
 * The swell field, all from the forecast: the water coloured by height;
 * crest marks across the direction of travel, drifting at a scaled-down group
 * speed set by the period; kept off land.
 */
export function createSwellField(
  meta: SwellFieldMeta,
  mask: LandMask | null
): ParticleField {
  // Offset of a point's first byte, and of each channel from it.
  const planar = meta.layout === 'planar'
  const points = meta.width * meta.height
  const stride = planar ? 1 : meta.bytesPerPoint
  const [cv, ch, cp] = planar ? [points, 2 * points, 3 * points] : [1, 2, 3]
  const unit = (b: number): number => (b / 254) * 2 - 1

  return {
    style: SWELL_STYLE,
    fill: SWELL_FILL,
    colorStops: SWELL_COLOR_STOPS,
    spec: { kind: 'swell', meta, masked: mask !== null },
    minSpeed: 0.1,
    // The mask's cells are ~5 km, so the coastal ones are let in: the
    // fill's water mask hides the crests there that are over land.
    allows: mask ? (lon, lat) => !mask.isInland(lon, lat) : undefined,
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
        if (frame[p + ch] === meta.noData) return
        weight += w
        du += unit(frame[p]) * w
        dv += unit(frame[p + cv]) * w
        height += (frame[p + ch] / 254) * meta.heightMax * w
        period += (frame[p + cp] / 254) * meta.periodMax * w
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
      const heightFactor = Math.max(
        HEIGHT_SPEED_MIN,
        Math.min(
          HEIGHT_SPEED_MAX,
          Math.sqrt(height / weight / HEIGHT_SPEED_REF_M)
        )
      )
      const periodFactor = Math.sqrt(period / weight / PERIOD_REF_S)
      const speed = GROUP_SPEED_REF * periodFactor * heightFactor
      return {
        u: (du / len) * speed,
        v: (dv / len) * speed,
        value: height / weight,
      }
    },
  }
}
