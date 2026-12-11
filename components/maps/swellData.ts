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
  /**
   * "planar": frames hold all of u, then v, height and period. Absent (an
   * older polvo): interleaved, one point's four bytes after another.
   */
  layout?: 'planar'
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
// (polvo's field; see fieldFill.ts), as Windy's waves
// layer does: teal for small seas, through azure and blue by 2 m,
// violet and magenta for big seas, pink past 6 m. The same on the light
// and dark map.
export const SWELL_FILL: FieldFillStyle = {
  opacity: 1,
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

// Short crest marks across the direction of travel, as Windy's: strokes
// along the crest with only a short trail behind. Measured off the Alentejo
// (a 1.5 m, 10 s sea from 305°), Windy's marks are ≈8.5 x 5.5 screenshot px
// at its zooms 9, 11 and 14, the long side along the crest in 95% of them;
// ours, with a ≈4 px crest and a trail up to 6 px, came out as squares.
// So crests run ≈4 px at 0.5 m up to ≈5.4 px from 2.5 m (× ±30% at random,
// so they don't read as hatching), 1.3-1.7 px thick, each smeared back along
// its travel by 1.5-2 px, up to 4 px for fast long-period seas, fading
// steeply back from a crisp leading edge (crestSmear; Atlantic drift
// ≈0.22 px/frame, Alboran ≈0.10). Cut to 2.5 px, the trail faded out of
// sight and the marks read as bare slashes. No blur: soft front
// edges read as blurred. Windy's zoom is ≈0.34 above ours at the same view.
// They're spread a little apart (one per 420 px²), leaving Windy's gaps.
// Drawn in overlay: a lighter, whiter shade of the fill under each (pale
// blue on blue, pale pink on magenta; ×1.5, then 42% toward white, at most),
// not white paint, each a little brighter or fainter than the next
// (opacityJitter). They live only a few seconds (2.5–6 s), fading in and
// out, so they stay spread evenly over the sea; long-lived ones drifted into
// streams with gaps between. They drift at ≈0.1 px/frame for a 9 s, 1.5 m
// sea (see the speed notes above), slowing down zoomed out as each pixel
// covers more sea, but less than the wind (≈54% at zoom 6, 39% at zoom 5).
// Zoomed out they shrink a little, to 80% of their zoom-8 size by zoom
// 6 (but keep their line width, so they stay solid dashes like Windy's
// rather than striped wisps), and get up to 2.5× denser (Windy's at zoom 5
// are ≈60% and ≈2.3×, but smaller read as a dust of specks), within the
// engine's particle cap.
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
    // [zoom, minPx, maxPx]: a short trail on every crest, as Windy's (a
    // longer one for fast seas), shortening further below 6.
    byZoom: [
      [8.5, 1.5, 4],
      [7.5, 2, 4],
      [6, 1.5, 3.5],
      [5, 1.2, 2.5],
      [4, 1, 2],
    ],
    stepPx: 1,
    // Steep, so the trail runs from the crest's colour to transparent, as
    // Windy's: the copies overlap (stepPx under the stroke width) and add up,
    // so a flatter fade (0.6-0.8) filled in as a solid block.
    fadePower: 2,
  },
  lengthJitter: 0.3,
  opacityJitter: 0.5,
  overlay: { strength: 0.5, whiten: 0.42 },
  slowWhenZoomedOut: true,
  zoomOutSpeedSlope: 0.45,
  minZoomSize: 0.8,
  // Windy's marks keep one size zoomed in (≈8.5 × 5.5 screenshot px at its
  // zooms 9, 11 and 14); grown 1.2× they read as blocks.
  maxZoomSize: 1,
  keepWidthZoomedOut: true,
  maxZoomedOutDensity: 2.5,
  // Zoomed in, Windy's marks are ≈75% as many as ours were (Costa
  // Vicentina, ≈105 vs 130 per 100k px at zoom 11, ≈66 vs 85 at 14), and
  // they keep thinning past 14 where zoomDensityFactor holds (Arrifana,
  // ≈48 at Windy's 15 vs our ≈62 at ≈15.3).
  densityByZoom: [
    [8, 1],
    [9.5, 0.75],
    [13.5, 0.75],
    [15.5, 0.5],
  ],
  // And they drift slower as you zoom in, where ours kept one on-screen
  // speed from zoom 8 (judged by eye against Windy: "way slower" by zoom
  // 11 off Aljezur, slower still at its zoom 15 off Arrifana).
  speedByZoom: [
    [8.5, 1],
    [11, 0.6],
    [15, 0.45],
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
