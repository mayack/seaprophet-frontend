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
