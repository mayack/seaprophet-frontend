#!/usr/bin/env node
/**
 * Builds public/sea-outline-v1.bin: the whole world's sea, coarse (~10 km),
 * which the swell fill draws while the detailed sea tiles for a view load
 * (components/maps/seaOutline.ts). It's the sea tileset's zoom-0 tile, so
 * scripts/build-sea-tiles.sh runs this after building sea.mbtiles:
 *
 *   tippecanoe-decode sea.mbtiles 0 0 0 > sea-z0.json
 *   node scripts/build-sea-outline.mjs sea-z0.json
 *
 * Format (little-endian): "SEAO", u16 version (1), u32 polygon count; per
 * polygon a u16 ring count (the first ring is the outline, the rest holes);
 * per ring a u32 point count, then that many i16 pairs: lon and lat in
 * hundredths of a degree.
 *
 * Bump the file name's version when the format or data changes, so browsers
 * holding the old one (it's cached as immutable) fetch the new one.
 */

/* eslint-disable no-console -- a command-line script: it reports what it wrote */
import fs from 'node:fs'
import path from 'node:path'

const input = process.argv[2]
if (!input) {
  console.error('Usage: node scripts/build-sea-outline.mjs sea-z0.json')
  process.exit(1)
}
const OUT = path.join(
  path.dirname(new URL(import.meta.url).pathname),
  '../public/sea-outline-v1.bin'
)

// tippecanoe-decode gives a collection of layers, each a collection.
const json = JSON.parse(fs.readFileSync(input, 'utf8'))
const features = json.features.flatMap((layer) => layer.features)
const polygons = features.flatMap((f) =>
  f.geometry.type === 'Polygon'
    ? [f.geometry.coordinates]
    : f.geometry.type === 'MultiPolygon'
      ? f.geometry.coordinates
      : []
)

const chunks = []
const header = Buffer.alloc(10)
header.write('SEAO', 0, 'ascii')
header.writeUInt16LE(1, 4)
header.writeUInt32LE(polygons.length, 6)
chunks.push(header)
let points = 0
for (const rings of polygons) {
  const count = Buffer.alloc(2)
  count.writeUInt16LE(rings.length)
  chunks.push(count)
  for (const ring of rings) {
    const buf = Buffer.alloc(4 + ring.length * 4)
    buf.writeUInt32LE(ring.length, 0)
    ring.forEach(([lon, lat], i) => {
      buf.writeInt16LE(Math.round(lon * 100), 4 + i * 4)
      buf.writeInt16LE(
        Math.round(Math.max(-85, Math.min(85, lat)) * 100),
        6 + i * 4
      )
    })
    chunks.push(buf)
    points += ring.length
  }
}
fs.writeFileSync(OUT, Buffer.concat(chunks))
console.log(
  `${OUT}: ${polygons.length} polygons, ${points} points, ${fs.statSync(OUT).size} bytes`
)
