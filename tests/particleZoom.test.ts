import { describe, expect, it } from 'vitest'
import {
  byZoom,
  smearAtZoom,
  zoomDensityFactor,
  zoomSizeFactor,
  zoomSpeedFactor,
} from '@/components/maps/particleZoom'

describe('zoom curves', () => {
  it('are all 1 at zoom 8', () => {
    expect(zoomSizeFactor(8)).toBe(1)
    expect(zoomDensityFactor(8)).toBe(1)
    expect(zoomSpeedFactor(8)).toBe(1)
  })

  it('size runs 0.6 (zoom 4 and out) to 1.2 (zoom 10 and in)', () => {
    expect(zoomSizeFactor(2)).toBeCloseTo(0.6)
    expect(zoomSizeFactor(4)).toBeCloseTo(0.6)
    expect(zoomSizeFactor(6)).toBeCloseTo(0.8)
    expect(zoomSizeFactor(9)).toBeCloseTo(1.1)
    expect(zoomSizeFactor(10)).toBeCloseTo(1.2)
    expect(zoomSizeFactor(16)).toBeCloseTo(1.2)
  })

  it('count grows as size^-3 zoomed out and thins to 0.4 by zoom 14', () => {
    expect(zoomDensityFactor(4)).toBeCloseTo(Math.pow(0.6, -3))
    expect(zoomDensityFactor(11)).toBeCloseTo(0.7)
    expect(zoomDensityFactor(14)).toBeCloseTo(0.4)
    expect(zoomDensityFactor(18)).toBeCloseTo(0.4)
  })

  it('speed halves every 1/slope zooms below 8, floored at 0.1', () => {
    expect(zoomSpeedFactor(12)).toBe(1)
    expect(zoomSpeedFactor(6)).toBeCloseTo(Math.pow(2, -1.5))
    expect(zoomSpeedFactor(6, 0.5)).toBeCloseTo(0.5)
    expect(zoomSpeedFactor(0)).toBe(0.1)
  })
})

describe('byZoom', () => {
  const stops: [number, number][] = [
    [8.5, 1],
    [11, 0.6],
    [15, 0.45],
  ]

  it('is 1 without stops', () => {
    expect(byZoom(undefined, 10)).toBe(1)
    expect(byZoom([], 10)).toBe(1)
  })

  it('holds the end values outside the stops and interpolates between', () => {
    expect(byZoom(stops, 3)).toBe(1)
    expect(byZoom(stops, 8.5)).toBe(1)
    expect(byZoom(stops, 9.75)).toBeCloseTo(0.8)
    expect(byZoom(stops, 11)).toBeCloseTo(0.6)
    expect(byZoom(stops, 13)).toBeCloseTo(0.525)
    expect(byZoom(stops, 20)).toBe(0.45)
  })
})

describe('smearAtZoom', () => {
  // Highest zoom first, as crestSmear.byZoom is written.
  const stops: [number, number, number][] = [
    [8.5, 1.5, 4],
    [6, 1.5, 3.5],
    [4, 1, 2],
  ]

  it('holds the end values outside the stops and interpolates between', () => {
    expect(smearAtZoom(stops, 12)).toEqual([1.5, 4])
    expect(smearAtZoom(stops, 8.5)).toEqual([1.5, 4])
    const [min, max] = smearAtZoom(stops, 5)
    expect(min).toBeCloseTo(1.25)
    expect(max).toBeCloseTo(2.75)
    expect(smearAtZoom(stops, 2)).toEqual([1, 2])
  })
})
