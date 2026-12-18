'use client'

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type mapboxgl from 'mapbox-gl'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import {
  attachSpotLayerInteractions,
  ensureSpotLayers,
  removeSpotLayers,
  resetSpotLayerState,
  updateSpotLayerData,
  updateSpotLayerTheme,
  type SpotLayerState,
} from './spotClusters'
import type { MapInstance } from './useMapInstance'

/** The spots' pins and clusters on the map. */
export function useSpotLayers(
  { mapRef, cameraRef, isLoaded, beforeRemove }: MapInstance,
  {
    isDark,
    onSpotClick,
  }: { isDark: boolean; onSpotClick?: (spot: SpotSummary) => void }
): {
  /** Show these spots, now or once the map has loaded. */
  updateSpotLayers: (spots: SpotSummary[]) => void
  /** Put the pins back after a style switch wiped them. */
  restoreSpotLayers: (map: mapboxgl.Map) => Promise<void>
} {
  const layerStateRef = useRef<SpotLayerState>({
    listenersAttached: false,
    hoverPopup: null,
  })
  const spotsRef = useRef<SpotSummary[]>([])

  // The map's click handlers are attached once, so they read the latest one.
  const onSpotClickRef = useRef(onSpotClick)
  useEffect(() => {
    onSpotClickRef.current = onSpotClick
  }, [onSpotClick])

  const syncToMap = useCallback(
    async (map: mapboxgl.Map, spots: SpotSummary[]): Promise<void> => {
      try {
        await ensureSpotLayers(map)
        attachSpotLayerInteractions(
          map,
          layerStateRef.current,
          (spot) => onSpotClickRef.current?.(spot),
          // Expanding a cluster is the user navigating the map → takeover, so a
          // pending auto-fly to their location won't yank them back afterwards.
          () => cameraRef.current?.markTakeover()
        )
        updateSpotLayerData(map, spots)
      } catch (err) {
        console.error('Failed to sync spot layers', err)
      }
    },
    [cameraRef]
  )

  const updateSpotLayers = useCallback(
    (spots: SpotSummary[]): void => {
      const map = mapRef.current
      if (!map) return
      spotsRef.current = spots
      if (isLoaded) void syncToMap(map, spots)
    },
    [mapRef, isLoaded, syncToMap]
  )

  // Spots can be fetched before the map fires `load`; replay once ready.
  useEffect(() => {
    const map = mapRef.current
    if (!isLoaded || !map || spotsRef.current.length === 0) return
    void syncToMap(map, spotsRef.current)
  }, [mapRef, isLoaded, syncToMap])

  const restoreSpotLayers = useCallback(
    async (map: mapboxgl.Map): Promise<void> => {
      resetSpotLayerState(layerStateRef.current)
      await syncToMap(map, spotsRef.current)
    },
    [syncToMap]
  )

  // Regenerate pin images after CSS theme vars settle.
  useEffect(() => {
    if (!isLoaded) return
    const frame = requestAnimationFrame(() => {
      const map = mapRef.current
      if (!map) return
      updateSpotLayerTheme(map).catch((err: unknown) => {
        console.error('Failed to refresh spot layer theme', err)
      })
    })
    return (): void => cancelAnimationFrame(frame)
  }, [mapRef, isDark, isLoaded])

  useLayoutEffect(
    () =>
      beforeRemove((map) => {
        removeSpotLayers(map)
        resetSpotLayerState(layerStateRef.current)
      }),
    [beforeRemove]
  )

  return { updateSpotLayers, restoreSpotLayers }
}
