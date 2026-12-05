'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type mapboxgl from 'mapbox-gl'
import { ParticleEngine, type ParticleField } from './particleEngine'
import { FieldFill } from './fieldFill'
import { createWindField, fetchWindFrame, fetchWindMeta } from './windData'
import { createSwellField, fetchSwellFrame, fetchSwellMeta } from './swellData'
import { loadLandMask } from '@/lib/landMask'
import { useTopBar, type MapLayer } from '@/contexts/TopBarContext'

export interface UseMapLayerReturn {
  activeLayer: MapLayer | null
  setActiveLayer: (layer: MapLayer | null) => void
  toggleLayers: () => void
  /** Frame index into the layer's times (3-hourly wind, 6-hourly swell). */
  bandIndex: number
  setBandIndex: (index: number) => void
  bandCount: number
  /** Left edge of the usable timeline — the "Now" frame index. */
  minBandIndex: number
  /** UTC ISO timestamp of the current frame ('' until the layer loads). */
  bandTime: string
  /** All frame timestamps (UTC ISO), for the timeline axis labels. */
  bandTimes: string[]
  isPlaying: boolean
  togglePlay: () => void
}

/** Where a layer's frames come from and how the engine reads them. */
interface LayerSource {
  /** Frame times plus the field that decodes them; null if unavailable. */
  load: () => Promise<{ times: string[]; field: ParticleField } | null>
  fetchFrame: (index: number) => Promise<Uint8Array | null>
  /**
   * Playback cadence. The cross-fade spans the ENTIRE interval, so during
   * playback the field is continuously morphing — one frame finishes
   * blending exactly as the next begins, and direction changes never snap.
   */
  playIntervalMs: number
}

const SOURCES: Record<MapLayer, LayerSource> = {
  wind: {
    load: async () => {
      const meta = await fetchWindMeta()
      return meta ? { times: meta.times, field: createWindField(meta) } : null
    },
    fetchFrame: fetchWindFrame,
    // 1.5 s per 3h frame sweeps the 7-day timeline in ~85 s.
    playIntervalMs: 1500,
  },
  swell: {
    load: async () => {
      // Without the mask, swell still shows; it just isn't clipped to the coast.
      const [meta, mask] = await Promise.all([fetchSwellMeta(), loadLandMask()])
      return meta
        ? { times: meta.times, field: createSwellField(meta, mask) }
        : null
    },
    fetchFrame: fetchSwellFrame,
    // 6h frames, played slowly so the sea doesn't churn: 7 days in ~84 s.
    playIntervalMs: 3000,
  },
}

const SCRUB_TRANSITION_MS = 350
// Timeline length assumed before a layer's meta arrives (7 days of 3h bands).
// Only affects the scrubber's initial extent; the real count replaces it.
const FALLBACK_BAND_COUNT = 56

/**
 * Index of the frame at or just before the real clock — the timeline's "Now".
 * Frames begin at the model run's start (up to ~a day in the past), so we
 * start the scrubber here rather than at frame 0, and treat this as the left
 * edge (past frames aren't shown).
 */
function nowFrameIndex(times: string[]): number {
  const now = Date.now()
  let idx = 0
  for (let i = 0; i < times.length; i++) {
    if (new Date(`${times[i]}:00Z`).getTime() <= now) idx = i
    else break
  }
  return idx
}

/**
 * Owns the animated particle overlay for the active layer (wind or swell):
 * switching layers creates a fresh Canvas2D engine (see particleEngine.ts),
 * scrubbing fetches + swaps frames. Frames are memoized per session and
 * layer — they come from public CDN-cacheable endpoints — so scrubbing back
 * and forth is instant after first touch.
 */
export function useMapLayer(
  map: mapboxgl.Map | null,
  isLoaded: boolean
): UseMapLayerReturn {
  // The active layer lives in TopBarContext: the bar above the map shows
  // only while a layer is on.
  const { activeLayer, setActiveLayer, toggleLayers } = useTopBar()
  const [bandIndex, setBandIndexState] = useState(0)
  // Left edge of the usable timeline (the "Now" frame). Frames before it are
  // in the past and hidden from the scrubber.
  const [minBandIndex, setMinBandIndex] = useState(0)
  const [times, setTimes] = useState<string[] | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)

  const engineRef = useRef<ParticleEngine | null>(null)
  // The colour fill under the particles, for layers that have one (swell).
  const fillRef = useRef<FieldFill | null>(null)
  const framesRef = useRef(new Map<string, Uint8Array>())
  // Guards against a slow frame fetch landing after the user scrubbed on.
  const wantedFrameRef = useRef(0)

  const loadFrame = useCallback(
    async (layer: MapLayer, index: number): Promise<Uint8Array | null> => {
      const key = `${layer}:${index}`
      const cached = framesRef.current.get(key)
      if (cached) return cached
      const frame = await SOURCES[layer].fetchFrame(index)
      if (frame) framesRef.current.set(key, frame)
      return frame
    },
    []
  )

  useEffect(() => {
    if (!map || !isLoaded || !activeLayer) return
    let cancelled = false

    const engine = new ParticleEngine(map)
    engineRef.current = engine
    let fill: FieldFill | null = null

    void (async () => {
      const loaded = await SOURCES[activeLayer].load()
      if (cancelled || !loaded) return
      const start = nowFrameIndex(loaded.times)
      const frame = await loadFrame(activeLayer, start)
      if (cancelled || !frame) return
      setTimes(loaded.times)
      setMinBandIndex(start)
      wantedFrameRef.current = start
      setBandIndexState(start)
      engine.setField(loaded.field, frame)
      if (loaded.field.fill) {
        const created = new FieldFill(map, loaded.field, loaded.field.fill)
        fill = created
        fillRef.current = created
        // Crests live only where the fill shows, and fade with it.
        engine.setVisibility((lon, lat) => created.opacityAt(lon, lat))
        created.setFrame(frame)
      }
    })()

    return (): void => {
      cancelled = true
      engine.destroy()
      engineRef.current = null
      fill?.destroy()
      fillRef.current = null
      setIsPlaying(false)
      setTimes(null)
    }
  }, [map, isLoaded, activeLayer, loadFrame])

  const togglePlay = useCallback((): void => {
    setIsPlaying((v) => !v)
  }, [])

  // Playback: advance one frame per tick, looping. Frames prefetch on first
  // pass via the same memoized loader the scrubber uses, so the second loop
  // is perfectly smooth even on slow networks.
  useEffect(() => {
    if (!isPlaying || !activeLayer || !times) return
    const layer = activeLayer
    const { playIntervalMs } = SOURCES[layer]
    const count = times.length
    const timer = setInterval(() => {
      setBandIndexState((current) => {
        // Loop within the visible window: past the end, jump back to "Now".
        const next = current + 1 > count - 1 ? minBandIndex : current + 1
        wantedFrameRef.current = next
        void loadFrame(layer, next).then((frame) => {
          if (frame && wantedFrameRef.current === next) {
            engineRef.current?.setFrame(frame, playIntervalMs)
            fillRef.current?.setFrame(frame, playIntervalMs)
          }
        })
        return next
      })
    }, playIntervalMs)
    return (): void => clearInterval(timer)
  }, [isPlaying, activeLayer, times, minBandIndex, loadFrame])

  const setBandIndex = useCallback(
    (index: number): void => {
      if (!activeLayer) return
      // Manual scrub takes over from playback.
      setIsPlaying(false)
      const count = times?.length ?? FALLBACK_BAND_COUNT
      const clamped = Math.max(minBandIndex, Math.min(count - 1, index))
      setBandIndexState(clamped)
      wantedFrameRef.current = clamped
      void loadFrame(activeLayer, clamped).then((frame) => {
        if (frame && wantedFrameRef.current === clamped) {
          engineRef.current?.setFrame(frame, SCRUB_TRANSITION_MS)
          fillRef.current?.setFrame(frame, SCRUB_TRANSITION_MS)
        }
      })
    },
    [activeLayer, times, minBandIndex, loadFrame]
  )

  return {
    activeLayer,
    setActiveLayer,
    toggleLayers,
    bandIndex,
    setBandIndex,
    bandCount: times?.length ?? FALLBACK_BAND_COUNT,
    minBandIndex,
    bandTime: times?.[bandIndex] ?? '',
    bandTimes: times ?? [],
    isPlaying,
    togglePlay,
  }
}
