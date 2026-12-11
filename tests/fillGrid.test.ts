import { describe, expect, it } from 'vitest'
import {
  blendValues,
  colourValues,
  crossFadeOpacities,
  LUT_SIZE,
  buildLut,
  gridSize,
  latFromMercatorY,
  mercatorY,
  sampleFillGrid,
  type Extent,
  type FillStop,
} from '@/components/maps/fillGrid'
import { FillSampler } from '@/components/maps/fillSampler'
import type { ParticleField } from '@/components/maps/particleEngine'

const stops: FillStop[] = [
  [0, 0, 0, 0],
  [10, 100, 200, 250, 0.5],
]
// The whole Web Mercator world.
const world: Extent = {
  west: -180,
  east: 180,
  yNorth: mercatorY(85.0511),
  ySouth: mercatorY(-85.0511),
}
const noDither = () => 0.5

describe('mercator', () => {
  it('round-trips latitudes and puts the equator in the middle', () => {
    expect(mercatorY(0)).toBeCloseTo(0.5)
    for (const lat of [-80, -33.3, 0, 37.1, 85])
      expect(latFromMercatorY(mercatorY(lat))).toBeCloseTo(lat, 9)
  })
})

describe('buildLut', () => {
  it('spans the ramp, alpha scaled to 0..255', () => {
    const lut = buildLut(stops)
    expect(lut.length).toBe(LUT_SIZE * 4)
    expect([...lut.slice(0, 4)]).toEqual([0, 0, 0, 255])
    expect([...lut.slice(-4)]).toEqual([100, 200, 250, 127.5])
    const mid = ((LUT_SIZE - 1) / 2) * 4
    expect(lut[Math.floor(mid / 4) * 4]).toBeCloseTo(50, 0)
  })
})

describe('gridSize', () => {
  it('stays within the 250k-cell budget with cells about square', () => {
    const { w, h } = gridSize(world)
    expect(w * h).toBeLessThanOrEqual(251_000)
    expect(w / h).toBeCloseTo(360 / (world.ySouth - world.yNorth) / 360, 1)
    const strip = gridSize({ ...world, east: -170 })
    expect(strip.h).toBe(1024)
  })
})

describe('sampleFillGrid', () => {
  const ext: Extent = {
    west: -10,
    east: 10,
    yNorth: mercatorY(10),
    ySouth: mercatorY(-10),
  }

  it('colours each cell by the field value, clear where there is no data', () => {
    // Value 10 east of 0°, no data west of it.
    const field = {
      sample: (_f: Uint8Array, lon: number) =>
        lon > 0 ? { u: 0, v: 0, value: 10 } : null,
    }
    const grid = sampleFillGrid(
      field,
      new Uint8Array(),
      ext,
      stops,
      false,
      undefined,
      noDither
    )
    const { w, h, rgba } = grid
    const at = (i: number, j: number) => [
      ...rgba.slice((j * w + i) * 4, (j * w + i) * 4 + 4),
    ]
    expect(at(w - 1, h - 1)).toEqual([100, 200, 250, 128])
    expect(at(0, 0)).toEqual([0, 0, 0, 0])
    expect(grid.maskSea.every((m) => m === 0)).toBe(true)
  })

  it('masks the sea by coverage, else by allows, when clipping', () => {
    const value = () => ({ u: 0, v: 0, value: 5 })
    const byCoverage = sampleFillGrid(
      { sample: value, coverage: (lon: number) => (lon < 0 ? 1 : 0) },
      new Uint8Array(),
      ext,
      stops,
      true
    )
    expect(byCoverage.maskSea[0]).toBe(1)
    expect(byCoverage.maskSea[byCoverage.w - 1]).toBe(0)
    const byAllows = sampleFillGrid(
      { sample: value, allows: (lon: number) => lon > 0 },
      new Uint8Array(),
      ext,
      stops,
      true
    )
    expect(byAllows.maskSea[0]).toBe(0)
    expect(byAllows.maskSea[byAllows.w - 1]).toBe(1)
  })

  it('samples at cell centres across the extent', () => {
    const lons: number[] = []
    const lats: number[] = []
    const grid = sampleFillGrid(
      {
        sample: (_f, lon, lat) => {
          lons.push(lon)
          lats.push(lat)
          return null
        },
      },
      new Uint8Array(),
      ext,
      stops,
      false
    )
    expect(grid).toMatchObject(gridSize(ext))
    const lonStep = 20 / grid.w
    expect(lons[0]).toBeCloseTo(-10 + lonStep / 2)
    expect(lons[grid.w - 1]).toBeCloseTo(10 - lonStep / 2)
    const yStep = (ext.ySouth - ext.yNorth) / grid.h
    expect(lats[0]).toBeCloseTo(latFromMercatorY(ext.yNorth + yStep / 2))
    expect(lats[lats.length - 1]).toBeCloseTo(
      latFromMercatorY(ext.ySouth - yStep / 2)
    )
  })
})

describe('FillSampler', () => {
  it('samples on the main thread where there is no worker', async () => {
    const field = {
      sample: () => ({ u: 0, v: 0, value: 10 }),
      colorStops: [],
      minSpeed: 0,
      spec: { kind: 'wind' },
    } as unknown as ParticleField
    const sampler = new FillSampler(field)
    const grid = await sampler.sample(new Uint8Array(), world, false)
    expect(grid.w * grid.h).toBeGreaterThan(0)
    expect(grid.values[0]).toBe(10)
    sampler.destroy()
  })
})

describe('crossFadeOpacities', () => {
  // Cover of two stacked layers, and the incoming frame's share of the colour.
  const blend = (t: number, opacity: number, onTop: boolean) => {
    const o = crossFadeOpacities(t, opacity, onTop)
    const [top, bottom] = onTop
      ? [o.incoming, o.outgoing]
      : [o.outgoing, o.incoming]
    const cover = 1 - (1 - top) * (1 - bottom)
    const incomingShare = onTop ? top : bottom * (1 - top)
    return { cover, incomingShare, o }
  }

  for (const opacity of [1, 0.85, 0.5]) {
    for (const onTop of [true, false]) {
      it(`keeps the cover at ${opacity} with the new frame ${onTop ? 'above' : 'below'}`, () => {
        for (let t = 0; t <= 1.0001; t += 0.05) {
          const { cover, incomingShare } = blend(t, opacity, onTop)
          expect(cover).toBeCloseTo(opacity, 6)
          // The colour moves from one frame to the other in step with t.
          expect(incomingShare).toBeCloseTo(t * opacity, 6)
        }
      })
    }
  }

  it('ends with only the new frame showing', () => {
    for (const onTop of [true, false]) {
      expect(crossFadeOpacities(1, 1, onTop)).toEqual({
        incoming: 1,
        outgoing: 0,
      })
      expect(crossFadeOpacities(1, 0.7, onTop).outgoing).toBe(0)
      expect(crossFadeOpacities(1, 0.7, onTop).incoming).toBeCloseTo(0.7, 9)
    }
  })
})

describe('blendValues', () => {
  const nan = Number.NaN
  const from = new Float32Array([0, 2, nan, 4, nan])
  const to = new Float32Array([10, 2, 6, nan, nan])

  it('moves each value t of the way', () => {
    const mid = blendValues(from, to, 0.25)
    expect(mid[0]).toBeCloseTo(2.5)
    expect(mid[1]).toBe(2)
  })

  it('takes the side that has data for its half of the way', () => {
    expect(blendValues(from, to, 0.4)[2]).toBeNaN()
    expect(blendValues(from, to, 0.6)[2]).toBe(6)
    expect(blendValues(from, to, 0.4)[3]).toBe(4)
    expect(blendValues(from, to, 0.6)[3]).toBeNaN()
    expect(blendValues(from, to, 0.5)[4]).toBeNaN()
  })

  it('ends on the new values', () => {
    expect([...blendValues(from, to, 1)]).toEqual([...to])
  })

  it('passes through the ramp rather than mixing its ends', () => {
    // Blue at 0 and 10, red at 5: halfway from 0 to 10 is red, where mixing
    // the two pictures would stay blue.
    const ramp: FillStop[] = [
      [0, 0, 0, 255],
      [5, 255, 0, 0],
      [10, 0, 0, 255],
    ]
    const half = blendValues(new Float32Array([0]), new Float32Array([10]), 0.5)
    const rgba = colourValues(half, ramp, buildLut(ramp), () => 0.5)
    expect([...rgba.slice(0, 3)]).toEqual([255, 0, 0])
  })
})
