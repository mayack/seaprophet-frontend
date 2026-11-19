#!/usr/bin/env node
/**
 * Builds public/land-mask-v1.bin, the coastline mask the swell layer uses to
 * keep particles off land (see lib/landMask.ts).
 *
 * Source: Natural Earth 1:10m land polygons (public domain). Download
 * ne_10m_land.zip from https://www.naturalearthdata.com/downloads/10m-physical-vectors/,
 * unzip it, and run:
 *
 *   node scripts/build-land-mask.mjs path/to/ne_10m_land.shp
 *
 * The polygons are scanline-filled onto a global 0.05° grid (~5.5 km): a
 * cell is land when its centre falls inside a land polygon (even-odd, so
 * holes stay water). Each row is stored as the columns where it flips
 * between water and land, starting from water, which keeps the file small.
 *
 * Format (little-endian):
 *   "LMSK", u16 version (1), u16 width, u16 height,
 *   f32 lon0, f32 lat0, f32 step  (lon0/lat0 = west/north edge of cell 0,0)
 *   then per row, north to south: u16 n, n × u16 column
 *
 * Bump the file name's version when the format or grid changes, so browsers
 * holding the old one (it's cached as immutable) fetch the new one.
 */

import fs from 'node:fs'
import path from 'node:path'

const STEP = 0.05
const WIDTH = Math.round(360 / STEP)
const HEIGHT = Math.round(180 / STEP)
const LON0 = -180
const LAT0 = 90
const OUT = path.join(
  path.dirname(new URL(import.meta.url).pathname),
  '..',
  'public',
  'land-mask-v1.bin'
)

const shpPath = process.argv[2]
if (!shpPath) {
  console.error(
    'usage: node scripts/build-land-mask.mjs path/to/ne_10m_land.shp'
  )
  process.exit(1)
}

/** Every ring of every polygon in a .shp file, as flat [lon, lat, ...] arrays. */
function readRings(file) {
  const buf = fs.readFileSync(file)
  const rings = []
  let offset = 100 // file header
  while (offset < buf.length) {
    const contentBytes = buf.readInt32BE(offset + 4) * 2
    const rec = offset + 8
    const shapeType = buf.readInt32LE(rec)
    if (shapeType === 5) {
      const numParts = buf.readInt32LE(rec + 36)
      const numPoints = buf.readInt32LE(rec + 40)
      const partsAt = rec + 44
      const pointsAt = partsAt + numParts * 4
      for (let p = 0; p < numParts; p++) {
        const start = buf.readInt32LE(partsAt + p * 4)
        const end =
          p + 1 < numParts ? buf.readInt32LE(partsAt + (p + 1) * 4) : numPoints
        const ring = new Float64Array((end - start) * 2)
        for (let i = start; i < end; i++) {
          ring[(i - start) * 2] = buf.readDoubleLE(pointsAt + i * 16)
          ring[(i - start) * 2 + 1] = buf.readDoubleLE(pointsAt + i * 16 + 8)
        }
        rings.push(ring)
      }
    }
    offset = rec + contentBytes
  }
  return rings
}

const rings = readRings(shpPath)

// Crossings of each row's centre latitude, per row.
const crossings = Array.from({ length: HEIGHT }, () => [])
for (const ring of rings) {
  const n = ring.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const x0 = ring[i * 2]
    const y0 = ring[i * 2 + 1]
    const x1 = ring[j * 2]
    const y1 = ring[j * 2 + 1]
    if (y0 === y1) continue
    const top = Math.max(y0, y1)
    const bottom = Math.min(y0, y1)
    // Rows whose centre latitude lies in [bottom, top).
    const rFirst = Math.max(0, Math.ceil((LAT0 - top) / STEP - 0.5))
    const rLast = Math.min(HEIGHT - 1, Math.floor((LAT0 - bottom) / STEP - 0.5))
    for (let r = rFirst; r <= rLast; r++) {
      const lat = LAT0 - (r + 0.5) * STEP
      if (lat < bottom || lat >= top) continue
      crossings[r].push(x0 + ((lat - y0) * (x1 - x0)) / (y1 - y0))
    }
  }
}

const chunks = []
const header = Buffer.alloc(22)
header.write('LMSK', 0, 'ascii')
header.writeUInt16LE(1, 4)
header.writeUInt16LE(WIDTH, 6)
header.writeUInt16LE(HEIGHT, 8)
header.writeFloatLE(LON0, 10)
header.writeFloatLE(LAT0, 14)
header.writeFloatLE(STEP, 18)
chunks.push(header)

let landCells = 0
for (let r = 0; r < HEIGHT; r++) {
  const xs = crossings[r].sort((a, b) => a - b)
  // Even-odd fill: cell c (centre lon0 + (c + 0.5) * step) is land when its
  // centre lies inside [xs[k], xs[k + 1]) for an even k.
  const flips = []
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const from = Math.max(0, Math.ceil((xs[k] - LON0) / STEP - 0.5))
    const to = Math.min(WIDTH, Math.ceil((xs[k + 1] - LON0) / STEP - 0.5))
    if (to <= from) continue
    // Adjacent spans (a polygon split at the antimeridian, or two touching
    // polygons) merge rather than flipping twice at the same column.
    if (flips.length && flips[flips.length - 1] === from) flips.pop()
    else flips.push(from)
    flips.push(to)
    landCells += to - from
  }
  // A span ending at the last column needs no closing flip.
  if (flips.length && flips[flips.length - 1] === WIDTH) flips.pop()
  const row = Buffer.alloc(2 + flips.length * 2)
  row.writeUInt16LE(flips.length, 0)
  flips.forEach((c, i) => row.writeUInt16LE(c, 2 + i * 2))
  chunks.push(row)
}

const out = Buffer.concat(chunks)
fs.writeFileSync(OUT, out)
process.stdout.write(
  `wrote ${OUT}: ${WIDTH}x${HEIGHT} cells, ${((100 * landCells) / (WIDTH * HEIGHT)).toFixed(1)}% land, ${out.length} bytes\n`
)
