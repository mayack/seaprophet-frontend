/**
 * Picks the sea out of Mapbox Streets' water shapes, which don't say what's
 * sea and what's a lake.
 *
 * The tiles say it by their shape. Each tile holds its own piece of every
 * water body that crosses it, cut at the tile's edge. A lake is a body that
 * closes up: inside one tile, or across a few loaded tiles whose pieces meet
 * along their shared edges. The sea never closes up; it always runs on into
 * tiles that aren't loaded. So the pieces are joined across tile edges into
 * bodies, and a body that closes up is a lake, unless it's big and the land
 * mask puts open sea inside it (a sea cut off at low zoom, where the strait
 * joining it to the ocean is drawn too thin to keep, like the Black Sea).
 *
 * A body that runs off the loaded tiles is the sea, a river, or a lake only
 * partly in view. The land mask tells those apart, roughly: one with no
 * point near the coast is a lake or reservoir well inland and is left out.
 */

type Position = GeoJSON.Position
type Coverage = (lon: number, lat: number) => number

/** A water feature as querySourceFeatures returns it, with its tile. */
export interface TileFeature {
  geometry: GeoJSON.Geometry
  tile?: { z: number; x: number; y: number }
}

// An open body with no point in a land mask cell at least this much sea is
// a lake or reservoir well inland (~5–10 km from the coast). Low, so no
// piece of the sea is ever mistaken for one.
const INLAND_COVERAGE = 0.05
// A closed body smaller than this (in degrees, each way) is a lake: no sea
// is cut off that small. Bigger ones are checked against the land mask.
const MIN_SEA_SPAN_DEG = 0.2
// Points tried inside a big closed body (per side) for open sea.
const SEA_SAMPLES = 8
const SEA_COVERAGE = 0.5

/** Where a piece covers one edge of its tile, in tile units (0..1). */
type Interval = [number, number]

interface Piece {
  rings: Position[][]
  z: number
  x: number
  y: number
  /** Per edge (left, right, top, bottom), where the piece runs across it. */
  edges: Interval[][]
  /** Runs into a tile that isn't loaded (or doesn't match up). */
  open: boolean
}

const LEFT = 0
const RIGHT = 1
const TOP = 2
const BOTTOM = 3
const OPPOSITE = [RIGHT, LEFT, BOTTOM, TOP]

function mercatorY(lat: number): number {
  const rad = (lat * Math.PI) / 180
  return (1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2
}

/**
 * Where a polygon (in tile units) covers the line `axis` = `at`, as sorted
 * intervals along the other axis, clipped to the tile.
 */
function crossing(
  rings: [number, number][][],
  axis: 0 | 1,
  at: number
): Interval[] {
  const hits: number[] = []
  const other = 1 - axis
  for (const ring of rings) {
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k]
      const b = ring[(k + 1) % ring.length]
      if (a[axis] < at === b[axis] < at) continue
      const t = (at - a[axis]) / (b[axis] - a[axis])
      hits.push(a[other] + t * (b[other] - a[other]))
    }
  }
  hits.sort((p, q) => p - q)
  const out: Interval[] = []
  for (let k = 0; k + 1 < hits.length; k += 2) {
    const lo = Math.max(0, hits[k])
    const hi = Math.min(1, hits[k + 1])
    if (hi > lo) out.push([lo, hi])
  }
  return out
}

function overlaps(a: Interval[], b: Interval[]): boolean {
  return a.some(([alo, ahi]) => b.some(([blo, bhi]) => alo < bhi && blo < ahi))
}

/** Whether (lon, lat) is inside a polygon, even-odd over its rings. */
function inside(rings: Position[][], lon: number, lat: number): boolean {
  let hit = false
  for (const ring of rings) {
    for (let k = 0, m = ring.length - 1; k < ring.length; m = k++) {
      const [xk, yk] = ring[k]
      const [xm, ym] = ring[m]
      if (
        yk > lat !== ym > lat &&
        lon < ((xm - xk) * (lat - yk)) / (ym - yk) + xk
      ) {
        hit = !hit
      }
    }
  }
  return hit
}

function makePiece(
  rings: Position[][],
  tile: { z: number; x: number; y: number }
): Piece | null {
  const n = 2 ** tile.z
  const local = rings.map((ring) =>
    ring.map(([lon, lat]): [number, number] => [
      ((lon + 180) / 360) * n - tile.x,
      mercatorY(lat) * n - tile.y,
    ])
  )
  // A piece wholly in the tile's buffer (the strip past its edge) is a copy
  // of a neighbour's; that tile draws it.
  let uMin = Infinity
  let uMax = -Infinity
  let vMin = Infinity
  let vMax = -Infinity
  for (const [u, v] of local[0]) {
    uMin = Math.min(uMin, u)
    uMax = Math.max(uMax, u)
    vMin = Math.min(vMin, v)
    vMax = Math.max(vMax, v)
  }
  if (uMax <= 0 || uMin >= 1 || vMax <= 0 || vMin >= 1) return null
  return {
    rings,
    ...tile,
    edges: [
      crossing(local, 0, 0),
      crossing(local, 0, 1),
      crossing(local, 1, 0),
      crossing(local, 1, 1),
    ],
    open: false,
  }
}

/** Whether the land mask puts open sea somewhere inside a closed body. */
function holdsOpenSea(body: Piece[], coverage: Coverage | undefined): boolean {
  let west = Infinity
  let east = -Infinity
  let south = Infinity
  let north = -Infinity
  for (const piece of body) {
    for (const [lon, lat] of piece.rings[0]) {
      west = Math.min(west, lon)
      east = Math.max(east, lon)
      south = Math.min(south, lat)
      north = Math.max(north, lat)
    }
  }
  if (east - west < MIN_SEA_SPAN_DEG && north - south < MIN_SEA_SPAN_DEG) {
    return false
  }
  if (!coverage) return true
  for (let j = 0; j < SEA_SAMPLES; j++) {
    const lat = south + ((j + 0.5) / SEA_SAMPLES) * (north - south)
    for (let i = 0; i < SEA_SAMPLES; i++) {
      const lon = west + ((i + 0.5) / SEA_SAMPLES) * (east - west)
      if (
        coverage(lon, lat) >= SEA_COVERAGE &&
        body.some((piece) => inside(piece.rings, lon, lat))
      ) {
        return true
      }
    }
  }
  return false
}

/**
 * The polygons of `features` (Mapbox Streets water, from querySourceFeatures)
 * that are the sea or joined to it, leaving out lakes and reservoirs.
 * `coverage` is the land mask's sea fraction, 0..1, where there is one.
 */
export function seaPolygons(
  features: TileFeature[],
  coverage?: Coverage
): Position[][][] {
  const pieces: Piece[] = []
  const byTile = new Map<string, Piece[]>()
  for (const f of features) {
    const g = f.geometry
    const tile = f.tile
    const polygons =
      g.type === 'Polygon'
        ? [g.coordinates]
        : g.type === 'MultiPolygon'
          ? g.coordinates
          : []
    for (const rings of polygons) {
      if (!rings.length || rings[0].length < 3) continue
      // Without its tile there's nothing to join it by: keep it.
      const piece = tile
        ? makePiece(rings, tile)
        : { rings, z: 0, x: 0, y: 0, edges: [[], [], [], []], open: true }
      if (!piece) continue
      pieces.push(piece)
      if (!tile) continue
      const key = `${tile.z}/${tile.x}/${tile.y}`
      const list = byTile.get(key)
      if (list) list.push(piece)
      else byTile.set(key, [piece])
    }
  }

  // Join pieces that meet across a tile edge into bodies.
  const parent = pieces.map((_, k) => k)
  const index = new Map(pieces.map((p, k) => [p, k]))
  const root = (k: number): number => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]]
    return k
  }
  for (const piece of pieces) {
    if (piece.open) continue
    const n = 2 ** piece.z
    piece.edges.forEach((intervals, edge) => {
      if (!intervals.length) return
      const nx =
        edge === LEFT
          ? (piece.x - 1 + n) % n
          : edge === RIGHT
            ? (piece.x + 1) % n
            : piece.x
      const ny =
        edge === TOP ? piece.y - 1 : edge === BOTTOM ? piece.y + 1 : piece.y
      const neighbours =
        ny < 0 || ny >= n ? undefined : byTile.get(`${piece.z}/${nx}/${ny}`)
      // Each stretch of edge it covers has to meet water in the next tile.
      const matched = intervals.every((interval) => {
        let hit = false
        for (const other of neighbours ?? []) {
          if (!overlaps([interval], other.edges[OPPOSITE[edge]])) continue
          parent[root(index.get(other)!)] = root(index.get(piece)!)
          hit = true
        }
        return hit
      })
      if (!matched) piece.open = true
    })
  }

  const bodies = new Map<number, Piece[]>()
  pieces.forEach((piece, k) => {
    const r = root(k)
    const body = bodies.get(r)
    if (body) body.push(piece)
    else bodies.set(r, [piece])
  })

  const out: Position[][][] = []
  for (const body of bodies.values()) {
    const keep = body.some((piece) => piece.open)
      ? !coverage ||
        body.some((piece) =>
          piece.rings[0].some(
            ([lon, lat]) => coverage(lon, lat) >= INLAND_COVERAGE
          )
        )
      : holdsOpenSea(body, coverage)
    if (keep) for (const piece of body) out.push(piece.rings)
  }
  return out
}
