import { describe, expect, it } from 'vitest'
import { zoomLook, type ZoomRow } from '@/components/maps/particleZoom'
import { createSwellField } from '@/components/maps/swellData'
import { createWindField } from '@/components/maps/windData'

const rows: ZoomRow[] = [
  { at: 4, size: 0.8, width: 1, count: 2.5, speed: 0.3, smear: [1, 2] },
  { at: 8, size: 1, width: 1, count: 1, speed: 1, smear: [2, 4] },
  { at: 12, size: 1.2, width: 1.4, count: 0.5, speed: 0.6 },
]

describe('zoomLook', () => {
  it('reads a row exactly at its zoom', () => {
    expect(zoomLook(rows, 8)).toEqual({
      size: 1,
      width: 1,
      count: 1,
      speed: 1,
      smear: [2, 4],
    })
  })

  it('interpolates every value linearly between rows', () => {
    const look = zoomLook(rows, 6)
    expect(look.size).toBeCloseTo(0.9)
    expect(look.count).toBeCloseTo(1.75)
    expect(look.speed).toBeCloseTo(0.65)
    expect(look.smear[0]).toBeCloseTo(1.5)
    expect(look.smear[1]).toBeCloseTo(3)
  })

  it('holds the end rows past either end', () => {
    expect(zoomLook(rows, 1)).toEqual(zoomLook(rows, 4))
    expect(zoomLook(rows, 20)).toEqual(zoomLook(rows, 12))
  })

  it('reads a row without smear as no trail', () => {
    expect(zoomLook(rows, 12).smear).toEqual([0, 0])
    expect(zoomLook(rows, 10).smear).toEqual([1, 2])
  })
})

describe('layer zoom tables', () => {
  const meta = {
    width: 4,
    height: 3,
    lon0: -180,
    lat0: 90,
    step: 90,
    times: [],
    generatedAt: '',
  }
  const tables = {
    swell: createSwellField(
      {
        ...meta,
        bytesPerPoint: 4,
        noData: 255,
        heightMax: 15,
        periodMax: 25.4,
      },
      null
    ).style!.zoom,
    wind: createWindField({ ...meta, uMin: -40, uMax: 40, vMin: -40, vMax: 40 })
      .style!.zoom,
  }

  for (const [name, table] of Object.entries(tables)) {
    it(`${name}: ascends, positive, and is the base look at zoom 8`, () => {
      for (let i = 1; i < table.length; i++)
        expect(table[i].at).toBeGreaterThan(table[i - 1].at)
      for (const r of table) {
        for (const v of [r.size, r.width, r.count, r.speed])
          expect(v).toBeGreaterThan(0)
      }
      const at8 = zoomLook(table, 8)
      expect([at8.size, at8.width, at8.count, at8.speed]).toEqual([1, 1, 1, 1])
    })
  }
})
