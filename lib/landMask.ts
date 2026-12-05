/**
 * Global land/water mask (0.05°, ~5.5 km) that keeps swell particles off
 * land. Built from Natural Earth by scripts/build-land-mask.mjs, which also
 * documents the file format; served from public/ and cached as immutable.
 *
 * Decoded once per session into a bitset (7200×3600 bits ≈ 3.2 MB), so a
 * lookup is one bit read: the particle engine asks once per particle per
 * animation frame.
 */

const MASK_URL = '/land-mask-v1.bin'
const HEADER_BYTES = 22
// Offset, in cells, of the samples landFraction averages.
const SPREAD = 0.75

export interface LandMask {
  isLand: (lon: number, lat: number) => boolean
  /**
   * How much land is around a point, 0..1, blended over the nearby cells.
   * Its 0.5 contour curves smoothly between cell centres, so an edge drawn
   * from it follows the coast instead of the grid's staircase.
   */
  landFraction: (lon: number, lat: number) => number
}

let loading: Promise<LandMask | null> | null = null

function decode(buffer: ArrayBuffer): LandMask | null {
  const view = new DataView(buffer)
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  )
  if (magic !== 'LMSK' || view.getUint16(4, true) !== 1) return null
  const width = view.getUint16(6, true)
  const height = view.getUint16(8, true)
  const lon0 = view.getFloat32(10, true)
  const lat0 = view.getFloat32(14, true)
  const step = view.getFloat32(18, true)

  const bits = new Uint8Array(Math.ceil((width * height) / 8))
  let offset = HEADER_BYTES
  for (let row = 0; row < height; row++) {
    const flips = view.getUint16(offset, true)
    offset += 2
    // Flips come in (land start, land end) pairs; an odd count means the
    // last span runs to the end of the row.
    for (let k = 0; k < flips; k += 2) {
      const from = view.getUint16(offset + k * 2, true)
      const to =
        k + 1 < flips ? view.getUint16(offset + (k + 1) * 2, true) : width
      for (let col = from; col < to; col++) {
        const i = row * width + col
        bits[i >> 3] |= 1 << (i & 7)
      }
    }
    offset += flips * 2
  }

  /** Cell (col, row) as 0/1; columns wrap, rows past the poles are land. */
  const cell = (col: number, row: number): number => {
    if (row < 0 || row >= height) return 1
    const c = ((col % width) + width) % width
    const i = row * width + c
    return (bits[i >> 3] >> (i & 7)) & 1
  }
  const colOf = (lon: number): number =>
    ((((lon - lon0) % 360) + 360) % 360) / step

  /** Bilinear blend of the cells around grid point (x, y), in cell units. */
  const bilinear = (x: number, y: number): number => {
    const c = Math.floor(x)
    const r = Math.floor(y)
    const fx = x - c
    const fy = y - r
    const top = cell(c, r) * (1 - fx) + cell(c + 1, r) * fx
    const bottom = cell(c, r + 1) * (1 - fx) + cell(c + 1, r + 1) * fx
    return top * (1 - fy) + bottom * fy
  }

  return {
    isLand(lon, lat) {
      return cell(Math.floor(colOf(lon)), Math.floor((lat0 - lat) / step)) === 1
    },
    landFraction(lon, lat) {
      // Grid coordinates relative to cell centres.
      const x = colOf(lon) - 0.5
      const y = (lat0 - lat) / step - 0.5
      // Bilinear alone rounds each step's corners but keeps the staircase.
      // Averaging it over a 3×3 spread of SPREAD cells smooths the edge into
      // curves, at the cost of thinning features a cell or two across.
      let sum = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          sum += bilinear(x + dx * SPREAD, y + dy * SPREAD)
        }
      }
      return sum / 9
    },
  }
}

/** The mask, fetched and decoded once per session. Null if it can't load. */
export function loadLandMask(): Promise<LandMask | null> {
  loading ??= fetch(MASK_URL)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buffer) => (buffer ? decode(buffer) : null))
    .catch(() => null)
    .then((mask) => {
      // Don't memoize a failure: let the next layer toggle retry.
      if (!mask) loading = null
      return mask
    })
  return loading
}
