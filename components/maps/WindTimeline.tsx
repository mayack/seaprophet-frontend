'use client'

import React from 'react'
import { Play, Pause } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'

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
}

/** UTC ISO like "2026-07-12T09:00" → Date (frames are stored without the Z). */
function frameDate(iso: string): Date {
  return new Date(`${iso}:00Z`)
}

/**
 * Absolute label for a frame: "Now" on the current band, otherwise a short
 * weekday plus 24h local clock time — e.g. "Thu 12:00", "Sun 04:00".
 */
function frameLabel(iso: string, isNow: boolean): string {
  if (isNow) return 'Now'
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
 * Wind forecast timeline, laid flat in the top bar: play/pause, a scrubber,
 * and the selected frame's day and time. The bar around it holds the layer
 * icon and the close button. Drives the same band state as the map's particle
 * layer; starts at the "Now" frame (minBandIndex).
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
}: WindTimelineProps): React.JSX.Element {
  const maxIndex = Math.max(minBandIndex, bandCount - 1)

  const label = frameLabel(bandTime, bandIndex === minBandIndex)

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
      <Slider
        value={[bandIndex]}
        min={minBandIndex}
        max={maxIndex}
        step={1}
        onValueChange={(value) => {
          const next = Array.isArray(value) ? value[0] : value
          setBandIndex(next)
        }}
        aria-label={`${layerLabel} forecast time`}
        className="flex-1"
      />
      {/* Selected frame, inline so nothing hangs out of the bar. Fixed width
          so the slider doesn't resize as the label changes. */}
      <span className="ml-2 w-16 shrink-0 text-left text-xs font-medium whitespace-nowrap tabular-nums">
        {label}
      </span>
    </div>
  )
}
