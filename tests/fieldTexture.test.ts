import { describe, expect, it } from 'vitest'
import {
  fieldTexture,
  nearestFill,
  rampPixels,
} from '@/components/maps/fieldTexture'
import type { SwellFieldMeta } from '@/components/maps/fieldContract'

describe('nearestFill', () => {
  it('points every cell at its nearest source, with the distance', () => {
    // 5 × 1 row, source at the left end.
    const { near, dist } = nearestFill(5, 1, (i) => i === 0)
    expect(Array.from(near)).toEqual([0, 0, 0, 0, 0])
    expect(Array.from(dist)).toEqual([0, 1, 2, 3, 4])
  })

  it('leaves cells unset when there is no source', () => {
    const { near } = nearestFill(2, 2, () => false)
    expect(Array.from(near)).toEqual([-1, -1, -1, -1])
  })
})

describe('rampPixels', () => {
  it('spans the stops end to end', () => {
    const px = rampPixels([
      [0, 0, 0, 0],
      [10, 250, 100, 50],
    ])
    expect(Array.from(px.slice(0, 4))).toEqual([0, 0, 0, 255])
    expect(Array.from(px.slice(-4))).toEqual([250, 100, 50, 255])
  })
})

describe('fieldTexture', () => {
  it('carries the sea height over land cells', () => {
    const meta = {
      width: 3,
      height: 1,
      lon0: 0,
      lat0: 0,
      step: 1,
      layout: 'planar',
      times: [],
      generatedAt: '',
      bytesPerPoint: 4,
      noData: 255,
      heightMax: 10,
      periodMax: 20,
    } satisfies SwellFieldMeta
    // Planar u, v, height, period; height 127 (5 m) at sea, then land.
    const frame = new Uint8Array([0, 0, 0, 0, 0, 0, 127, 255, 255, 0, 0, 0])
    const out = fieldTexture({ kind: 'swell', meta }, frame, 10)
    expect(Array.from(out)).toEqual([128, 128, 128])
  })
})
