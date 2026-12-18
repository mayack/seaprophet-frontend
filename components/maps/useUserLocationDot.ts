'use client'

import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import type mapboxgl from 'mapbox-gl'
import { CONFIG } from '@/constants/config'
import { layerBeforeId } from './mapLayerStack'
import type { MapInstance } from './useMapInstance'
import {
  createUserLocationMarker,
  USER_LOCATION_LAYER_ID,
  type UserLocationLayer,
} from './utils'

export interface UserLocation {
  latitude: number
  longitude: number
}

const { maxRetries, retryDelayMs } = CONFIG.map.userMarker

/** The blue dot: where the user is, drawn on the map. */
export function useUserLocationDot({ mapRef, beforeRemove }: MapInstance): {
  /** The dot, or null while there is none. */
  dotRef: RefObject<UserLocationLayer | null>
  /** Add the dot, or move it. */
  placeDot: (location: UserLocation) => void
  removeDot: () => void
  /** Put the dot back after a style switch wiped it. */
  restoreDot: (map: mapboxgl.Map) => void
} {
  const dotRef = useRef<UserLocationLayer | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>(null)
  // Shared by every placement until one succeeds, so a stream of new fixes
  // can't keep retrying forever against a style that never loads.
  const retriesRef = useRef(0)

  const cancelRetry = useCallback((): void => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = null
  }, [])

  const placeDot = useCallback(
    (location: UserLocation): void => {
      // A newer location replaces one still waiting for the map's style.
      cancelRetry()

      const place = (): void => {
        const map = mapRef.current
        if (!map) return
        try {
          dotRef.current = createUserLocationMarker(
            map,
            location,
            dotRef.current,
            layerBeforeId(map, USER_LOCATION_LAYER_ID)
          )
          retriesRef.current = 0
        } catch {
          // The style isn't loaded yet.
          if (retriesRef.current >= maxRetries) {
            retriesRef.current = 0
            return
          }
          retriesRef.current += 1
          retryTimerRef.current = setTimeout(place, retryDelayMs)
        }
      }
      place()
    },
    [mapRef, cancelRetry]
  )

  const removeDot = useCallback((): void => {
    dotRef.current?.remove()
    dotRef.current = null
  }, [])

  const restoreDot = useCallback((map: mapboxgl.Map): void => {
    const existing = dotRef.current
    if (!existing) return
    const { lat, lng } = existing.getLngLat()
    existing.remove()
    dotRef.current = createUserLocationMarker(
      map,
      { latitude: lat, longitude: lng },
      undefined,
      layerBeforeId(map, USER_LOCATION_LAYER_ID)
    )
  }, [])

  useLayoutEffect(
    () =>
      beforeRemove(() => {
        cancelRetry()
        retriesRef.current = 0
        removeDot()
      }),
    [beforeRemove, cancelRetry, removeDot]
  )

  return { dotRef, placeDot, removeDot, restoreDot }
}
