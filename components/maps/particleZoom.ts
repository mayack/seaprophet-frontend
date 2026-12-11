/**
 * How a particle layer changes with zoom: one table per layer
 * (ParticleStyle.zoom), so what a mark looks like at any zoom can be read
 * off a single row instead of worked out from several interacting curves.
 *
 * Every factor is relative to the layer's own base look (its lineWidth,
 * crest length, pxPerParticle and speedScale), which by convention is its
 * look at zoom 8.
 */

export interface ZoomRow {
  /** Map zoom. Rows ascend; linear between them, held past either end. */
  at: number
  /** Mark size: a crest's length, a streak's tail. */
  size: number
  /** Line width. */
  width: number
  /** Particle count. */
  count: number
  /** On-screen speed. Applied where crest trails measure speed, so they keep their length. */
  speed: number
  /** Crests: [min, max] trail length in CSS px before `size` (crestSmear). */
  smear?: [number, number]
}

/** One zoom's values, interpolated from the table. */
export type ZoomLook = Required<Omit<ZoomRow, 'at'>>

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** The table's look at `zoom`. Rows without `smear` read as no trail. */
export function zoomLook(rows: readonly ZoomRow[], zoom: number): ZoomLook {
  const pick = (r: ZoomRow): ZoomLook => ({
    size: r.size,
    width: r.width,
    count: r.count,
    speed: r.speed,
    smear: r.smear ?? [0, 0],
  })
  if (zoom <= rows[0].at) return pick(rows[0])
  for (let i = 1; i < rows.length; i++) {
    const b = rows[i]
    if (zoom > b.at) continue
    const a = rows[i - 1]
    const t = (zoom - a.at) / (b.at - a.at)
    const sa = a.smear ?? [0, 0]
    const sb = b.smear ?? [0, 0]
    return {
      size: lerp(a.size, b.size, t),
      width: lerp(a.width, b.width, t),
      count: lerp(a.count, b.count, t),
      speed: lerp(a.speed, b.speed, t),
      smear: [lerp(sa[0], sb[0], t), lerp(sa[1], sb[1], t)],
    }
  }
  return pick(rows[rows.length - 1])
}
