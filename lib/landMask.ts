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

export interface LandMask {
  isLand: (lon: number, lat: number) => boolean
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

  return {
    isLand(lon, lat) {
      const col = Math.floor(((((lon - lon0) % 360) + 360) % 360) / step)
      const row = Math.floor((lat0 - lat) / step)
      if (row < 0 || row >= height) return true
      const i = row * width + Math.min(col, width - 1)
      return (bits[i >> 3] & (1 << (i & 7))) !== 0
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
