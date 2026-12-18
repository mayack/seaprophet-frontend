'use client'

import { useCallback } from 'react'
import type mapboxgl from 'mapbox-gl'
import { CONFIG } from '@/constants/config'
import type { UseMapboxOptions, UseMapboxReturn } from '@/types/map'
import { useMapInstance } from './useMapInstance'
import { useMapStyle } from './useMapStyle'
import { useSpotLayers } from './useSpotLayers'
import { useUserLocation } from './useUserLocation'
import { useMapTheme } from './utils'

/** The app's map: its instance, base style, spot pins and the user's location. */
export function useMapbox({
  center = CONFIG.map.defaults.center,
  zoom = CONFIG.map.defaults.zoom,
  showUserLocation = false,
  onSpotClick,
  skipInitialFlyTo = false,
  skipAutoUserLocation = false,
  styleMode = 'default',
}: UseMapboxOptions = {}): UseMapboxReturn {
  const { isDark, mapStyle, isThemeReady } = useMapTheme(styleMode)
  const instance = useMapInstance({
    center,
    zoom,
    styleMode,
    isDark,
    isThemeReady,
  })
  const { restoreDot, ...location } = useUserLocation(instance, {
    enabled: showUserLocation,
    skipInitialFlyTo,
    skipAutoRequest: skipAutoUserLocation,
  })
  const { updateSpotLayers, restoreSpotLayers } = useSpotLayers(instance, {
    isDark,
    onSpotClick,
  })

  // The dot goes back last, so it can slot in beneath the pins.
  const restoreLayers = useCallback(
    (map: mapboxgl.Map): void => {
      void restoreSpotLayers(map).then(() => restoreDot(map))
    },
    [restoreSpotLayers, restoreDot]
  )
  useMapStyle(instance, mapStyle, restoreLayers)

  // Zoom buttons count as the user taking over the camera, so the controller
  // owns them (it bumps the takeover epoch and cancels any pending auto-fly).
  const { cameraRef } = instance
  const zoomIn = useCallback(() => cameraRef.current?.zoomBy(1), [cameraRef])
  const zoomOut = useCallback(() => cameraRef.current?.zoomBy(-1), [cameraRef])

  return {
    mapRef: instance.containerRef,
    map: instance.map,
    camera: instance.camera,
    isLoaded: instance.isLoaded,
    updateSpotLayers,
    zoomIn,
    zoomOut,
    ...location,
  }
}
