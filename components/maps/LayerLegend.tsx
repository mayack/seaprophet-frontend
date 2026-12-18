'use client'

import React from 'react'
import { cn } from '@/lib/utils'
import type { MapLayer } from '@/contexts/TopBarContext'
import type { FillStop } from './fieldFill'
import { WIND_FILL } from './windData'
import { SWELL_FILL } from './swellData'

interface Scale {
  /** Unit in the scale's first cell, e.g. "kt". */
  unit: string
  /** Labelled values in that unit, one equal-width cell each. */
  ticks: number[]
  /** The fill ramp, keyed by the field's own value. */
  stops: FillStop[]
  /** A field value (the ramp's key) in the shown unit. */
  toUnit: (value: number) => number
}

const MS_TO_KT = 1.943844

const SCALES: Record<MapLayer, Scale> = {
  // Wind speed, m/s in the data.
  wind: {
    unit: 'kt',
    ticks: [0, 5, 10, 20, 30, 40, 60],
    stops: WIND_FILL.colorStops,
    toUnit: (ms) => ms * MS_TO_KT,
  },
  // Total wave height (swell and wind sea), already in metres.
  swell: {
    unit: 'm',
    ticks: [0.5, 1, 1.5, 2, 6, 9],
    stops: SWELL_FILL.colorStops,
    toUnit: (m) => m,
  },
}

// Gradient samples along the bar: enough that the piecewise mapping and the
// ramp both read as smooth.
const GRADIENT_SAMPLES = 64

/** The ramp's colour at a value in the shown unit. */
function colorAt({ stops, toUnit }: Scale, value: number): string {
  let k = 0
  while (k < stops.length - 2 && value > toUnit(stops[k + 1][0])) k++
  const [v0, r0, g0, b0] = stops[k]
  const [v1, r1, g1, b1] = stops[k + 1]
  const a = toUnit(v0)
  const t = Math.max(0, Math.min(1, (value - a) / (toUnit(v1) - a)))
  const mix = (x: number, y: number): number => Math.round(x + (y - x) * t)
  return `rgb(${mix(r0, r1)} ${mix(g0, g1)} ${mix(b0, b1)})`
}

/**
 * The bar's background, laid out as Windy's: equal cells (the unit, then
 * each tick), every label centred in its cell over the colour of its own
 * value, the colour running piecewise-linearly between cell centres. The
 * unit's cell carries the scale's start (0, or the first tick if that is 0).
 */
function gradient(scale: Scale): string {
  const anchors = [Math.min(0, scale.ticks[0]), ...scale.ticks]
  const cells = anchors.length
  const valueAt = (x: number): number => {
    const c = x * cells - 0.5 // position in cell-centre units
    if (c <= 0) return anchors[0]
    if (c >= cells - 1) return anchors[cells - 1]
    const i = Math.floor(c)
    return anchors[i] + (anchors[i + 1] - anchors[i]) * (c - i)
  }
  const parts = Array.from({ length: GRADIENT_SAMPLES + 1 }, (_, n) => {
    const x = n / GRADIENT_SAMPLES
    return `${colorAt(scale, valueAt(x))} ${(x * 100).toFixed(2)}%`
  })
  return `linear-gradient(to right, ${parts.join(', ')})`
}

/** The colour scale of a map layer's fill, Windy-style. */
export function LayerLegend({
  layer,
  className,
  style,
}: {
  layer: MapLayer
  className?: string
  style?: React.CSSProperties
}): React.JSX.Element {
  const scale = SCALES[layer]
  return (
    <div
      aria-label={`${layer === 'wind' ? 'Wind speed' : 'Wave height'} scale, ${scale.unit}`}
      role="img"
      style={{ ...style, background: gradient(scale) }}
      className={cn(
        'flex h-4 w-64 items-center overflow-hidden rounded-full text-[9px] leading-none font-semibold text-white tabular-nums shadow-sm ring-1 ring-black/10 [text-shadow:0_0_2px_rgb(0_0_0/0.6)]',
        className
      )}
    >
      {[scale.unit, ...scale.ticks].map((label) => (
        <span key={label} className="flex-1 text-center">
          {label}
        </span>
      ))}
    </div>
  )
}
