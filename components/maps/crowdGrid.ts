/**
 * Particles per screen cell, rebuilt every frame, so long-lived particles
 * stay evenly spread. Where flows meet head-on, particles stream in and
 * never leave; the engine fades out the extras in an overfull cell and
 * respawns into sparse ones, which also refills where flows spread apart.
 *
 * The standard alternative (earth.nullschool, webgl-wind) is short or
 * randomly cut lifetimes everywhere, which with few, large particles reads
 * as constant twinkling; this only recycles where particles pile up.
 */

const CELL_PX = 40
// A cell holding more than this × the average (and at least MIN_CAP) is
// overfull.
const OVERFULL_FACTOR = 2.5
const MIN_CAP = 3

export class CrowdGrid {
  private counts = new Uint16Array(0)
  private cols = 0
  private width = 0
  private height = 0
  private total = 0

  /** Start a new count over a width × height (CSS px) screen. */
  reset(width: number, height: number): void {
    const cols = Math.max(1, Math.ceil(width / CELL_PX))
    const rows = Math.max(1, Math.ceil(height / CELL_PX))
    if (this.counts.length === cols * rows) this.counts.fill(0)
    else this.counts = new Uint16Array(cols * rows)
    this.cols = cols
    this.width = width
    this.height = height
    this.total = 0
  }

  /** Count a particle at screen (x, y); off screen is ignored. */
  add(x: number, y: number): void {
    const cell = this.cellAt(x, y)
    if (cell < 0) return
    this.counts[cell]++
    this.total++
  }

  /** Uncount a particle at (x, y), e.g. one that's leaving. */
  remove(x: number, y: number): void {
    const cell = this.cellAt(x, y)
    if (cell < 0 || this.counts[cell] === 0) return
    this.counts[cell]--
    this.total--
  }

  /** Whether (x, y)'s cell holds well over the average. */
  isOverfull(x: number, y: number): boolean {
    const cell = this.cellAt(x, y)
    if (cell < 0) return false
    return (
      this.counts[cell] > Math.max(MIN_CAP, this.average() * OVERFULL_FACTOR)
    )
  }

  /** Whether (x, y)'s cell holds fewer than average (true before a count). */
  isSparse(x: number, y: number): boolean {
    const cell = this.cellAt(x, y)
    if (cell < 0) return true
    return this.counts[cell] < Math.max(1, this.average())
  }

  private average(): number {
    return this.counts.length ? this.total / this.counts.length : 0
  }

  private cellAt(x: number, y: number): number {
    if (this.counts.length === 0) return -1
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return -1
    return Math.floor(y / CELL_PX) * this.cols + Math.floor(x / CELL_PX)
  }
}
