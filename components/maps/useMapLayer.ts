'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type mapboxgl from 'mapbox-gl'
import { ParticleEngine, type ParticleField } from './particleEngine'
import { FieldFill } from './fieldFill'
import { createWindField, fetchWindFrame, fetchWindMeta } from './windData'
import { createSwellField, fetchSwellFrame, fetchSwellMeta } from './swellData'
import { loadLandMask } from '@/lib/landMask'
import { useTopBar, type MapLayer } from '@/contexts/TopBarContext'
import { useMapTheme } from './utils'
import { nearestFrameIndex, nowFrameIndex, withinForecast } from './frameTimes'

export interface UseMapLayerReturn {
  activeLayer: MapLayer | null
  setActiveLayer: (layer: MapLayer | null) => void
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
  /** `version` names the field's build (its meta's generatedAt). */
  load: () => Promise<{
    times: string[]
    version: string
    field: ParticleField
    /** Byte length of each of this build's frames (see loadFrame). */
    frameBytes: number
  } | null>
  fetchFrame: (index: number, version: string) => Promise<Uint8Array | null>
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
      return meta
        ? {
            times: meta.times,
            version: meta.generatedAt,
            field: createWindField(meta),
            frameBytes: meta.width * meta.height * 2,
          }
        : null
    },
    fetchFrame: fetchWindFrame,
    // 1.5 s per 3h frame sweeps the 5-day timeline in ~60 s.
    playIntervalMs: 1500,
  },
  swell: {
    load: async () => {
      // Without the mask, swell still shows; it just isn't clipped to the coast.
      const [meta, mask] = await Promise.all([fetchSwellMeta(), loadLandMask()])
      return meta
        ? {
            times: meta.times,
            version: meta.generatedAt,
            field: createSwellField(meta, mask),
            frameBytes: meta.width * meta.height * meta.bytesPerPoint,
          }
        : null
    },
    fetchFrame: fetchSwellFrame,
    // 6h frames, played slowly so the sea doesn't churn: 5 days in ~60 s.
    playIntervalMs: 3000,
  },
}

// Decoded frames kept in memory, all layers together, least recently used
// dropped first. At 0.25° a wind frame is 2 MB and a swell frame 4 MB, so a
// full playback would otherwise hold ~83 MB per layer. Dropped frames come
// back from the browser's HTTP cache (their URLs are versioned).
const FRAME_CACHE_BYTES = 64 * 1024 * 1024
// Timeline length assumed before a layer's meta arrives (5 days of 3h bands).
// Only affects the scrubber's initial extent; the real count replaces it.
const FALLBACK_BAND_COUNT = 40
/**
 * Owns the animated particle overlay for the active layer (wind or swell):
 * switching layers creates a fresh Canvas2D engine (see particleEngine.ts),
 * scrubbing fetches + swaps frames. Recent frames are memoized (up to
 * FRAME_CACHE_BYTES) and the rest come from public CDN-cacheable endpoints,
 * so scrubbing back and forth is quick after first touch.
 */
export function useMapLayer(
  map: mapboxgl.Map | null,
  isLoaded: boolean,
  /**
   * Pause the particles and hold playback (e.g. while the mobile spot sheet
   * covers the map); both pick up again when this goes false.
   */
  suspended = false
): UseMapLayerReturn {
  // The active layer lives in TopBarContext: the bar above the map shows
  // only while a layer is on.
  const { activeLayer, setActiveLayer } = useTopBar()
  const [bandIndex, setBandIndexState] = useState(0)
  // Left edge of the usable timeline (the "Now" frame). Frames before it are
  // in the past and hidden from the scrubber.
  const [minBandIndex, setMinBandIndex] = useState(0)
  const [times, setTimes] = useState<string[] | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)

  const engineRef = useRef<ParticleEngine | null>(null)
  // The colour fill under the particles, for layers that have one (swell).
  const fillRef = useRef<FieldFill | null>(null)
  // Insertion order is recency: a hit moves its frame to the end.
  const framesRef = useRef(new Map<string, Uint8Array>())
  const frameBytesRef = useRef<Partial<Record<MapLayer, number>>>({})
  // Each layer's field build (meta generatedAt), set when the layer loads:
  // part of every frame's URL and cache key, so a rebuild never mixes in
  // frames of the last one.
  const versionsRef = useRef<Partial<Record<MapLayer, string>>>({})
  // The frame the timeline is on, always in step with bandIndex. Guards
  // against a slow frame fetch landing after the user scrubbed on.
  const wantedFrameRef = useRef(0)
  // The time picked on the timeline (a frame's ISO time), or null on "Now".
  // Kept across a switch of layer, so the new one opens at the same moment
  // rather than back at Now; cleared when the layers are turned off.
  const pickedTimeRef = useRef<string | null>(null)
  // The layer `times` (and bandIndex) belong to. While a newly picked layer
  // loads, the timeline keeps showing the last one's, so it doesn't blank.
  const timesLayerRef = useRef<MapLayer | null>(null)
  // Read when an engine is created, so one made while suspended starts paused.
  const suspendedRef = useRef(suspended)
  // Light map: particles switch to the field's deeper colours.
  const { isDark } = useMapTheme()
  const lightRef = useRef(!isDark)

  const loadFrame = useCallback(
    async (layer: MapLayer, index: number): Promise<Uint8Array | null> => {
      const version = versionsRef.current[layer]
      if (version === undefined) return null
      const key = `${layer}:${version}:${index}`
      const frames = framesRef.current
      const cached = frames.get(key)
      if (cached) {
        frames.delete(key)
        frames.set(key, cached)
        return cached
      }
      const frame = await SOURCES[layer].fetchFrame(index, version)
      // A frame of another size is from a rebuild on a different grid since
      // this meta loaded: read with this meta's offsets it would be garbage.
      // Keep showing the current frame; reloading the layer picks it up.
      if (!frame || frame.length !== frameBytesRef.current[layer]) return null
      frames.set(key, frame)
      let bytes = 0
      for (const f of frames.values()) bytes += f.length
      for (const [k, f] of frames) {
        if (bytes <= FRAME_CACHE_BYTES || k === key) break
        frames.delete(k)
        bytes -= f.length
      }
      return frame
    },
    []
  )

  useEffect(() => {
    if (!activeLayer) pickedTimeRef.current = null
    if (!map || !isLoaded || !activeLayer) return
    let cancelled = false

    const engine = new ParticleEngine(map)
    engine.setPaused(suspendedRef.current)
    engine.setLight(lightRef.current)
    engineRef.current = engine
    let fill: FieldFill | null = null

    void (async () => {
      const loaded = await SOURCES[activeLayer].load()
      if (cancelled || !loaded) return
      versionsRef.current[activeLayer] = loaded.version
      frameBytesRef.current[activeLayer] = loaded.frameBytes
      const times = withinForecast(loaded.times)
      const start = nowFrameIndex(times)
      // The time picked on the last layer, or Now.
      const picked = pickedTimeRef.current
      const index = picked ? nearestFrameIndex(times, picked, start) : start
      const frame = await loadFrame(activeLayer, index)
      if (cancelled || !frame) return
      timesLayerRef.current = activeLayer
      setTimes(times)
      setMinBandIndex(start)
      wantedFrameRef.current = index
      setBandIndexState(index)
      engine.setField(loaded.field, frame)
      if (loaded.field.fill && loaded.field.spec) {
        const created = new FieldFill(map, loaded.field.spec, loaded.field.fill)
        created.setDark(!lightRef.current)
        fill = created
        fillRef.current = created
        // Crests only on the water the fill colours.
        engine.setMask(created.waterMask)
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
    }
  }, [map, isLoaded, activeLayer, loadFrame])

  useEffect(() => {
    lightRef.current = !isDark
    engineRef.current?.setLight(!isDark)
    fillRef.current?.setDark(isDark)
  }, [isDark])

  useEffect(() => {
    suspendedRef.current = suspended
    engineRef.current?.setPaused(suspended)
  }, [suspended])

  const togglePlay = useCallback((): void => {
    setIsPlaying((v) => !v)
  }, [])

  // Playback: advance one frame per tick, looping. Frames prefetch on first
  // pass via the same memoized loader the scrubber uses, so the second loop
  // is perfectly smooth even on slow networks.
  useEffect(() => {
    // Suspended: hold the current frame; isPlaying stays on, so playback
    // carries on from here once the map is uncovered.
    if (!isPlaying || suspended || !activeLayer || !times) return
    const layer = activeLayer
    const { playIntervalMs } = SOURCES[layer]
    const count = times.length
    const timer = setInterval(() => {
      // Loop within the visible window: past the end, jump back to "Now".
      const following = wantedFrameRef.current + 1
      const next = following > count - 1 ? minBandIndex : following
      wantedFrameRef.current = next
      pickedTimeRef.current = next === minBandIndex ? null : times[next]
      setBandIndexState(next)
      void loadFrame(layer, next).then((frame) => {
        if (frame && wantedFrameRef.current === next) {
          engineRef.current?.setFrame(frame, playIntervalMs)
          // Over the whole tick, so the colours never stop moving: the next
          // hour morphs on from wherever this one got to.
          fillRef.current?.setFrame(frame, playIntervalMs)
        }
      })
    }, playIntervalMs)
    return (): void => clearInterval(timer)
  }, [isPlaying, suspended, activeLayer, times, minBandIndex, loadFrame])

  const setBandIndex = useCallback(
    (index: number): void => {
      if (!activeLayer) return
      // Manual scrub takes over from playback.
      setIsPlaying(false)
      const count = times?.length ?? FALLBACK_BAND_COUNT
      const clamped = Math.max(minBandIndex, Math.min(count - 1, index))
      setBandIndexState(clamped)
      wantedFrameRef.current = clamped
      pickedTimeRef.current =
        clamped === minBandIndex ? null : (times?.[clamped] ?? null)
      // The timeline still shows the last layer's frames while this one
      // loads: the load lands on the picked time instead.
      if (timesLayerRef.current !== activeLayer) return
      void loadFrame(activeLayer, clamped).then((frame) => {
        // Straight to the picked frame, no cross-fade: a click or drag
        // should show that time at once (only playback morphs).
        if (frame && wantedFrameRef.current === clamped) {
          engineRef.current?.setFrame(frame)
          fillRef.current?.setFrame(frame)
        }
      })
    },
    [activeLayer, times, minBandIndex, loadFrame]
  )

  return {
    activeLayer,
    setActiveLayer,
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
