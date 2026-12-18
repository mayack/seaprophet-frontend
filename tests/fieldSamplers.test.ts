import { describe, expect, it } from 'vitest'
import {
  createSwellField,
  type SwellFieldMeta,
} from '@/components/maps/swellData'
import { createWindField, type WindFieldMeta } from '@/components/maps/windData'

// A 90° grid: columns at 180°W, 90°W, 0°, 90°E; rows at 90°N, 0°, 90°S.
const GRID = { width: 4, height: 3, lon0: -180, lat0: 90, step: 90 }
const POINTS = GRID.width * GRID.height

/** Interleaved bytes from per-point channel values, and the planar copy. */
function frames(perPoint: (p: number) => number[], channels: number) {
  const interleaved = new Uint8Array(POINTS * channels)
  const planar = new Uint8Array(POINTS * channels)
  for (let p = 0; p < POINTS; p++) {
    perPoint(p).forEach((b, c) => {
      interleaved[p * channels + c] = b
      planar[c * POINTS + p] = b
    })
  }
  return { interleaved, planar }
}

describe('swell sampler', () => {
  // Height and period bytes read as tenths (byte 15 = 1.5 m, 90 = 9 s).
  const meta: SwellFieldMeta = {
    ...GRID,
    bytesPerPoint: 4,
    noData: 255,
    heightMax: 25.4,
    periodMax: 25.4,
    times: [],
    generatedAt: '',
  }
  const EAST = [254, 127]
  const field = createSwellField(meta, null)
  const planarField = createSwellField({ ...meta, layout: 'planar' }, null)

  it('reads height, and the travel direction at the 9 s, 1.5 m reference speed', () => {
    const { interleaved } = frames(() => [...EAST, 15, 90], 4)
    const s = field.sample(interleaved, -180, 90)!
    expect(s.value).toBeCloseTo(1.5)
    expect(s.u).toBeCloseTo(0.78 * 9)
    expect(s.v).toBeCloseTo(0)
  })

  it('reads planar frames as the interleaved ones', () => {
    const { interleaved, planar } = frames(
      (p) => [
        (p * 53) % 255,
        (p * 97) % 255,
        (p * 31) % 200,
        40 + (p % 7) * 10,
      ],
      4
    )
    for (const [lon, lat] of [
      [-170, 80],
      [-45, 10],
      [100, -60],
      [179, 0],
    ]) {
      expect(planarField.sample(planar, lon, lat)).toEqual(
        field.sample(interleaved, lon, lat)
      )
    }
  })

  it('carries sea values up to land instead of fading them', () => {
    // Columns 0 and 1 sea (1.5 m), columns 2 and 3 no data.
    const { interleaved } = frames(
      (p) => (p % 4 < 2 ? [...EAST, 15, 90] : [127, 127, 255, 0]),
      4
    )
    expect(field.sample(interleaved, -45, 45)!.value).toBeCloseTo(1.5)
    expect(field.sample(interleaved, 45, 45)).toBeNull()
  })

  it('blends across the dateline', () => {
    // 90°E holds 1 m, 180° (column 0) 3 m: halfway, at 135°E, 2 m.
    const { interleaved } = frames(
      (p) => [...EAST, p % 4 === 3 ? 10 : p % 4 === 0 ? 30 : 0, 90],
      4
    )
    expect(field.sample(interleaved, 135, 90)!.value).toBeCloseTo(2)
    expect(field.sample(interleaved, -225, 90)!.value).toBeCloseTo(2)
  })

  it('keeps small seas moving at the height floor and scales speed with period', () => {
    const tiny = frames(() => [...EAST, 1, 90], 4).interleaved
    expect(field.sample(tiny, 0, 0)!.u).toBeCloseTo(0.78 * 9 * 0.35)
    const long = frames(() => [...EAST, 15, 160], 4).interleaved
    expect(field.sample(long, 0, 0)!.u).toBeCloseTo(
      0.78 * 9 * Math.sqrt(16 / 9)
    )
  })

  it('keeps particles off inland cells when given a mask', () => {
    const mask = {
      isLand: (lon: number) => lon > 0,
      isInland: (lon: number) => lon > 5,
    }
    const masked = createSwellField(meta, mask)
    expect(masked.allows!(10, 0)).toBe(false)
    expect(masked.allows!(-10, 0)).toBe(true)
  })
})

describe('wind sampler', () => {
  const meta: WindFieldMeta = {
    ...GRID,
    uMin: -40,
    uMax: 40,
    vMin: -40,
    vMax: 40,
    times: [],
    generatedAt: '',
  }
  const ms = (b: number) => -40 + (b * 80) / 255
  const field = createWindField(meta)
  const planarField = createWindField({ ...meta, layout: 'planar' })

  it('returns a uniform wind exactly, anywhere', () => {
    const { interleaved } = frames(() => [191, 64], 2)
    for (const [lon, lat] of [
      [-180, 90],
      [33, -12],
      [179.9, -89],
    ]) {
      const s = field.sample(interleaved, lon, lat)!
      expect(s.u).toBeCloseTo(ms(191))
      expect(s.v).toBeCloseTo(ms(64))
      expect(s.value).toBeCloseTo(Math.hypot(ms(191), ms(64)))
    }
  })

  it('reads planar frames as the interleaved ones', () => {
    const { interleaved, planar } = frames(
      (p) => [(p * 53) % 256, (p * 97) % 256],
      2
    )
    for (const [lon, lat] of [
      [-170, 80],
      [-45, 10],
      [100, -60],
    ]) {
      const a = planarField.sample(planar, lon, lat)!
      const b = field.sample(interleaved, lon, lat)!
      expect(a.u).toBeCloseTo(b.u)
      expect(a.v).toBeCloseTo(b.v)
    }
  })

  it('varies smoothly across grid lines and the dateline', () => {
    const { interleaved } = frames((p) => [(p * 53) % 256, (p * 97) % 256], 2)
    for (const lon of [-90, 0, 180]) {
      const a = field.sample(interleaved, lon - 0.01, 20)!
      const b = field.sample(interleaved, lon + 0.01, 20)!
      expect(Math.abs(a.u - b.u)).toBeLessThan(0.05)
      expect(Math.abs(a.v - b.v)).toBeLessThan(0.05)
    }
  })
})
