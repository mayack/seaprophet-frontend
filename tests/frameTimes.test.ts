import { describe, expect, it } from 'vitest'
import {
  nearestFrameIndex,
  nowFrameIndex,
  withinForecast,
} from '@/components/maps/frameTimes'

const sixHourly = (days: number) =>
  Array.from({ length: days * 4 }, (_, i) =>
    new Date(Date.UTC(2026, 11, 11, i * 6)).toISOString().slice(0, 16)
  )

describe('frame times', () => {
  it('keeps 5 days from the first frame', () => {
    const times = withinForecast(sixHourly(7))
    expect(times).toHaveLength(20)
    expect(times[19]).toBe('2026-12-15T18:00')
    expect(withinForecast([])).toEqual([])
  })

  it('starts the timeline at the frame at or just before now', () => {
    const times = sixHourly(5)
    const at = (iso: string) => nowFrameIndex(times, Date.parse(iso))
    expect(at('2026-12-11T00:00Z')).toBe(0)
    expect(at('2026-12-11T05:59Z')).toBe(0)
    expect(at('2026-12-11T06:00Z')).toBe(1)
    expect(at('2026-12-10T12:00Z')).toBe(0)
    expect(at('2027-01-01T00:00Z')).toBe(19)
  })

  it('lands on the nearest frame to a time, from the left edge on', () => {
    const times = sixHourly(5) // 00, 06, 12, 18 UTC from 2026-12-11
    // An exact frame.
    expect(nearestFrameIndex(times, '2026-12-12T18:00', 0)).toBe(7)
    // A 3-hourly wind time between two 6-hourly frames: the earlier one.
    expect(nearestFrameIndex(times, '2026-12-12T21:00', 0)).toBe(7)
    expect(nearestFrameIndex(times, '2026-12-12T22:00', 0)).toBe(8)
    // Before the left edge, or past the end: the edge, the last frame.
    expect(nearestFrameIndex(times, '2026-12-11T00:00', 3)).toBe(3)
    expect(nearestFrameIndex(times, '2027-01-01T00:00', 0)).toBe(19)
  })
})
