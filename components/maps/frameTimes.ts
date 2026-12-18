/** The map timeline's frame times: polvo's UTC ISO stamps without seconds. */

// Forecast length shown, matching polvo's FORECAST_DAYS. Also trims a longer
// meta (an older polvo, or meta cached in Redis from before the change).
const FORECAST_DAYS = 5
const DAY_MS = 24 * 60 * 60 * 1000

/** Frames within FORECAST_DAYS of the first one. */
export function withinForecast(times: string[]): string[] {
  if (times.length === 0) return times
  const end = new Date(`${times[0]}:00Z`).getTime() + FORECAST_DAYS * DAY_MS
  return times.filter((t) => new Date(`${t}:00Z`).getTime() < end)
}

/**
 * Index of the frame at or just before the real clock — the timeline's "Now".
 * Frames begin at the model run's start (up to ~a day in the past), so we
 * start the scrubber here rather than at frame 0, and treat this as the left
 * edge (past frames aren't shown).
 */
export function nowFrameIndex(
  times: string[],
  now: number = Date.now()
): number {
  let idx = 0
  for (let i = 0; i < times.length; i++) {
    if (new Date(`${times[i]}:00Z`).getTime() <= now) idx = i
    else break
  }
  return idx
}

/**
 * Index of the frame nearest to `time` from `minIndex` on (the earlier one
 * on a tie), for landing on the same moment in a layer with other frame
 * times (wind is 3-hourly, swell 6-hourly).
 */
export function nearestFrameIndex(
  times: string[],
  time: string,
  minIndex: number
): number {
  const target = new Date(`${time}:00Z`).getTime()
  let best = minIndex
  let bestGap = Infinity
  for (let i = minIndex; i < times.length; i++) {
    const gap = Math.abs(new Date(`${times[i]}:00Z`).getTime() - target)
    if (gap < bestGap) {
      best = i
      bestGap = gap
    }
  }
  return best
}
