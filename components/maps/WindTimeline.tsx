'use client'

import React from 'react'
import { Play, Pause } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'

interface WindTimelineProps {
  /** Active layer's name for screen readers, e.g. "Wind". */
  layerLabel: string
  isPlaying: boolean
  togglePlay: () => void
  bandIndex: number
  bandCount: number
  /** Left edge of the timeline (the "Now" frame). */
  minBandIndex: number
  setBandIndex: (index: number) => void
  bandTime: string
  /** Every frame's UTC ISO time, for splitting the track into days. */
  bandTimes: string[]
}

/** UTC ISO like "2026-07-12T09:00" → Date (frames are stored without the Z). */
function frameDate(iso: string): Date {
  return new Date(`${iso}:00Z`)
}

/**
 * Local midnights within the visible frames (minIndex..maxIndex) as track
 * positions (0–1), placed between the frames either side of them by time —
 * frames are 3- or 6-hourly in UTC, so midnight rarely lands on one exactly.
 */
function midnightFractions(
  times: string[],
  minIndex: number,
  maxIndex: number
): number[] {
  const span = maxIndex - minIndex
  if (span <= 0 || times.length <= maxIndex) return []
  const fractions: number[] = []
  for (let i = minIndex + 1; i <= maxIndex; i++) {
    const prev = frameDate(times[i - 1])
    const next = frameDate(times[i])
    if (prev.toDateString() === next.toDateString()) continue
    const midnight = new Date(next)
    midnight.setHours(0, 0, 0, 0)
    const step =
      (midnight.getTime() - prev.getTime()) / (next.getTime() - prev.getTime())
    fractions.push((i - 1 + Math.min(1, Math.max(0, step)) - minIndex) / span)
  }
  return fractions
}

/** Gap between day segments at each midnight (px). */
const DAY_GAP_PX = 4

/** Track position as CSS `left`, matching the edge-aligned 12px thumb. */
function trackLeft(fraction: number): string {
  return `calc(${fraction * 100}% + ${6 - fraction * 12}px)`
}

/**
 * Absolute label for a frame, the first one too: a short weekday plus 24h
 * local clock time — e.g. "Thu 12:00", "Sun 04:00".
 */
function frameLabel(iso: string): string {
  if (!iso) return '—'
  const date = frameDate(iso)
  const time = date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  const day = date.toLocaleDateString(undefined, { weekday: 'short' })
  return `${day} ${time}`
}

/**
 * Forecast timeline, laid flat in the layers bar: play/pause and a scrubber
 * split into one segment per day, with the selected
 * frame's day and time in a tooltip on the thumb. Drives the same band state
 * as the map's particle layer; starts at the "Now" frame (minBandIndex).
 */
export function WindTimeline({
  layerLabel,
  isPlaying,
  togglePlay,
  bandIndex,
  bandCount,
  minBandIndex,
  setBandIndex,
  bandTime,
  bandTimes,
}: WindTimelineProps): React.JSX.Element {
  const maxIndex = Math.max(minBandIndex, bandCount - 1)
  const span = maxIndex - minBandIndex

  // The frame under a hovering mouse, and the track's width then: while
  // set, the tooltip slides from the thumb to that frame and names it, so
  // you can read any time without scrubbing to it. Not while a button is
  // down (dragging moves the thumb itself) or for touch, which can't hover.
  const [hover, setHover] = React.useState<{
    index: number
    width: number
  } | null>(null)
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === 'touch' || e.buttons !== 0 || span <= 0) {
      setHover(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    // Frames sit between the thumb's centre at either end (6px in).
    const usable = rect.width - 12
    const f = Math.min(1, Math.max(0, (e.clientX - rect.left - 6) / usable))
    const index = minBandIndex + Math.round(f * span)
    setHover((h) =>
      h && h.index === index && h.width === rect.width
        ? h
        : { index, width: rect.width }
    )
  }

  const label = frameLabel(hover ? (bandTimes[hover.index] ?? '') : bandTime)
  const thumbLabel = frameLabel(bandTime)

  // Thumb position along the track as a 0–1 fraction. The thumb is edge-aligned
  // and 12px wide, so its center sits +6px in at 0% and −6px in at 100%;
  // trackLeft() folds that in for everything placed along the track.
  const fraction = span > 0 ? (bandIndex - minBandIndex) / span : 0
  // Day segments of the track: Now → first midnight → … → last frame.
  const bounds = [0, ...midnightFractions(bandTimes, minBandIndex, maxIndex), 1]
  const segments = bounds
    .slice(0, -1)
    .map((start, i) => ({ start, end: bounds[i + 1] }))
    .filter(({ start, end }) => end > start)
  // How far the tooltip slides from the thumb to the hovered frame (px).
  const tooltipShift =
    hover && span > 0
      ? ((hover.index - minBandIndex) / span - fraction) * (hover.width - 12)
      : 0

  return (
    <div className="flex w-full max-w-3xl items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="icon-circle-sm"
        onClick={togglePlay}
        aria-label={`${isPlaying ? 'Pause' : 'Play'} ${layerLabel.toLowerCase()} timeline`}
        className="shrink-0"
      >
        {isPlaying ? <Pause /> : <Play />}
      </Button>
      <div className="relative flex-1">
        {/* Built on base-ui's slider (what shadcn's Slider wraps) so the
            track can be drawn as day segments; the thumb matches shadcn's. */}
        <SliderPrimitive.Root
          value={[bandIndex]}
          min={minBandIndex}
          max={maxIndex}
          step={1}
          thumbAlignment="edge"
          onValueChange={(value) => {
            const next = Array.isArray(value) ? value[0] : value
            setBandIndex(next)
          }}
          className="w-full"
        >
          {/* The track is 4px tall: vertical padding (cancelled by negative
              margins, so layout is unchanged) makes the whole height of
              the bar's row hover and scrub it. Only vertical: base-ui maps
              the pointer's x across the Control's full width. */}
          <SliderPrimitive.Control
            className="relative -my-4 flex w-full touch-none items-center py-4 select-none"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(null)}
            onPointerDown={() => setHover(null)}
          >
            {/* One segment per day, a small gap at each midnight. The part
                before the thumb fills, as shadcn's range indicator does. */}
            <SliderPrimitive.Track className="relative h-1 w-full select-none">
              {segments.map(({ start: from, end: to }, i) => {
                const left =
                  i === 0
                    ? '0px'
                    : `calc(${trackLeft(from)} + ${DAY_GAP_PX / 2}px)`
                const endPos =
                  i === segments.length - 1
                    ? '100%'
                    : `calc(${trackLeft(to)} - ${DAY_GAP_PX / 2}px)`
                return (
                  <React.Fragment key={from}>
                    <span
                      className="absolute inset-y-0 rounded-full bg-muted"
                      style={{ left, right: `calc(100% - ${endPos})` }}
                    />
                    {(i === 0 || fraction > from) && (
                      <span
                        className="absolute inset-y-0 rounded-full bg-primary"
                        style={{
                          left,
                          right: `calc(100% - min(${endPos}, ${trackLeft(fraction)}))`,
                        }}
                      />
                    )}
                  </React.Fragment>
                )
              })}
            </SliderPrimitive.Track>
            <SliderPrimitive.Thumb
              aria-label={`${layerLabel} forecast time`}
              getAriaValueText={() => thumbLabel}
              className="relative block size-3 shrink-0 rounded-full border border-ring bg-white ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 focus-visible:ring-3 focus-visible:outline-hidden active:ring-3"
            >
              {/* Selected frame as a tooltip, a child of the thumb so it's
                  centred on it exactly (placing it separately along the track
                  drifted a pixel from base-ui's measured placement). It
                  overhangs the bar, above it (the bar sits near the bottom
                  of the map). 9px = an 8px gap + the thumb's 1px border, which
                  children sit inside. The arrow matches the app tooltip
                  (size-2.5 rotate-45 bg-foreground). On hover it slides
                  along to the frame under the mouse (tooltipShift); only
                  then, so a click or mouse-out snaps it back with the
                  thumb instead of trailing behind it. */}
              <span
                aria-hidden
                className={cn(
                  'pointer-events-none absolute bottom-full left-1/2 z-10 mb-[9px] rounded-md bg-foreground px-2 py-1 text-2xs font-medium whitespace-nowrap text-background tabular-nums',
                  hover &&
                    'transition-transform duration-150 ease-out motion-reduce:transition-none'
                )}
                style={{
                  transform: `translateX(calc(-50% + ${tooltipShift}px))`,
                }}
              >
                <span className="absolute bottom-1 left-1/2 size-2.5 -translate-x-1/2 translate-y-[calc(50%+2px)] rotate-45 rounded-[2px] bg-foreground" />
                {label}
              </span>
            </SliderPrimitive.Thumb>
          </SliderPrimitive.Control>
        </SliderPrimitive.Root>
      </div>
    </div>
  )
}
