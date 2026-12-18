import type { SwellFieldMeta, WindFieldMeta } from './fieldContract'

/**
 * What the GPU field layer (fieldLayer.ts) draws from: a frame turned into
 * two bytes a grid point, uploaded as one texture, and the colour ramp as
 * another. Pure, so it's tested on its own.
 */

/**
 * Colour ramp entry: [value, r, g, b], or with a fifth number, alpha 0..1
 * (ignored by the fill, which is opaque). Colours blend linearly between
 * stops.
 */
export type FillStop =
  [number, number, number, number] | [number, number, number, number, number]

/** Texels in the ramp texture, spanning 0..the last stop's value. */
export const RAMP_SIZE = 256

export type FieldSpec =
  | { kind: 'swell'; meta: SwellFieldMeta }
  | { kind: 'wind'; meta: WindFieldMeta }

export function mercatorY(lat: number): number {
  const rad = (lat * Math.PI) / 180
  return (1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2
}

export function latFromMercatorY(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
}

/** The ramp as RAMP_SIZE RGBA texels over 0..the last stop's value. */
export function rampPixels(stops: FillStop[]): Uint8Array {
  const top = stops[stops.length - 1][0]
  const out = new Uint8Array(RAMP_SIZE * 4)
  for (let i = 0; i < RAMP_SIZE; i++) {
    const value = (i / (RAMP_SIZE - 1)) * top
    let k = 0
    while (k < stops.length - 2 && value > stops[k + 1][0]) k++
    const a = stops[k]
    const b = stops[Math.min(k + 1, stops.length - 1)]
    const t =
      b[0] > a[0] ? Math.max(0, Math.min(1, (value - a[0]) / (b[0] - a[0]))) : 0
    for (let c = 1; c <= 3; c++) {
      out[i * 4 + c - 1] = Math.round(a[c] + (b[c] - a[c]) * t)
    }
    out[i * 4 + 3] = 255
  }
  return out
}

/**
 * The frame as one byte a grid point (rows from lat0 southwards): the value
 * as a position on the ramp, 0..255 over 0..rampTop (swell height in m,
 * wind speed in m/s).
 *
 * Swell has no data over land. Each land point takes the value of the
 * nearest point with data (a two-pass sweep, see nearestFill), so the
 * colour runs on into estuaries and harbours the coarse grid calls land.
 */
export function fieldTexture(
  spec: FieldSpec,
  frame: Uint8Array,
  rampTop: number
): Uint8Array {
  const { width: w, height: h } = spec.meta
  const n = w * h
  const out = new Uint8Array(n)
  const toRamp = (value: number): number =>
    Math.max(0, Math.min(255, Math.round((value / rampTop) * 255)))

  if (spec.kind === 'wind') {
    const m = spec.meta
    const uScale = (m.uMax - m.uMin) / 255
    const vScale = (m.vMax - m.vMin) / 255
    // Planar: all u bytes, then all v bytes; else interleaved u,v.
    const planar = m.layout === 'planar'
    for (let i = 0; i < n; i++) {
      const u = m.uMin + frame[planar ? i : 2 * i] * uScale
      const v = m.vMin + frame[planar ? n + i : 2 * i + 1] * vScale
      out[i] = toRamp(Math.hypot(u, v))
    }
    return out
  }

  const m = spec.meta
  const planar = m.layout === 'planar'
  const heightAt = (i: number): number =>
    frame[planar ? 2 * n + i : i * m.bytesPerPoint + 2]
  const near = nearestFill(w, h, (i) => heightAt(i) !== m.noData).near
  for (let i = 0; i < n; i++) {
    const j = near[i]
    if (j >= 0) out[i] = toRamp((heightAt(j) / 254) * m.heightMax)
  }
  return out
}

/**
 * For every cell of a w × h grid, the nearest cell where `source` holds
 * (`near`, -1 if none) and the distance to it in cells (`dist`), by a
 * two-pass chamfer sweep: exact along rows, columns and diagonals, a few
 * percent long in between, which is plenty here.
 */
export function nearestFill(
  w: number,
  h: number,
  source: (i: number) => boolean
): { near: Int32Array; dist: Float32Array } {
  const n = w * h
  const dist = new Float32Array(n).fill(Infinity)
  const near = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    if (source(i)) {
      dist[i] = 0
      near[i] = i
    }
  }
  const D = Math.SQRT2
  const relax = (i: number, j: number, step: number): void => {
    const d = dist[j] + step
    if (d < dist[i]) {
      dist[i] = d
      near[i] = near[j]
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (x > 0) relax(i, i - 1, 1)
      if (y > 0) {
        relax(i, i - w, 1)
        if (x > 0) relax(i, i - w - 1, D)
        if (x < w - 1) relax(i, i - w + 1, D)
      }
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x
      if (x < w - 1) relax(i, i + 1, 1)
      if (y < h - 1) {
        relax(i, i + w, 1)
        if (x < w - 1) relax(i, i + w + 1, D)
        if (x > 0) relax(i, i + w - 1, D)
      }
    }
  }
  return { near, dist }
}
