import earcut from 'earcut'
import { mercatorY } from './fieldTexture'

/**
 * The whole world's sea, coarse (~10 km), which the swell fill draws while
 * the detailed sea tiles for a view load: loaded once, so it's there
 * wherever the map goes, however fast. Built by
 * scripts/build-sea-outline.mjs, which also documents the file format;
 * served from public/ and cached as immutable.
 */

const OUTLINE_URL = '/sea-outline-v1.bin'
const HEADER_BYTES = 10

export interface SeaOutline {
  /** Mercator x, y pairs (0..1). */
  vertices: Float64Array
  /** Triangles, three vertex indices each. */
  indices: Uint32Array
}

let loading: Promise<SeaOutline | null> | null = null

function decode(buffer: ArrayBuffer): SeaOutline | null {
  const view = new DataView(buffer)
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  )
  if (magic !== 'SEAO' || view.getUint16(4, true) !== 1) return null
  const polygons = view.getUint32(6, true)
  const vertices: number[] = []
  const indices: number[] = []
  let offset = HEADER_BYTES
  for (let p = 0; p < polygons; p++) {
    const rings = view.getUint16(offset, true)
    offset += 2
    const flat: number[] = []
    const holes: number[] = []
    for (let r = 0; r < rings; r++) {
      const points = view.getUint32(offset, true)
      offset += 4
      if (r > 0) holes.push(flat.length / 2)
      for (let i = 0; i < points; i++, offset += 4) {
        const lon = view.getInt16(offset, true) / 100
        const lat = view.getInt16(offset + 2, true) / 100
        flat.push((lon + 180) / 360, mercatorY(lat))
      }
    }
    const base = vertices.length / 2
    for (const i of earcut(flat, holes, 2)) indices.push(base + i)
    for (const v of flat) vertices.push(v)
  }
  return {
    vertices: new Float64Array(vertices),
    indices: new Uint32Array(indices),
  }
}

/** The outline, fetched and triangulated once per session. Null if it can't load. */
export function loadSeaOutline(): Promise<SeaOutline | null> {
  loading ??= fetch(OUTLINE_URL)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buffer) => (buffer ? decode(buffer) : null))
    .catch(() => null)
    .then((outline) => {
      // Don't memoize a failure: let the next layer toggle retry.
      if (!outline) loading = null
      return outline
    })
  return loading
}
