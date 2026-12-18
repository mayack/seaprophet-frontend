'use client'

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'
import type mapboxgl from 'mapbox-gl'
import type { Coordinates, MapStyleMode } from '@/types/map'
import { MapCamera } from './mapCamera'
import { setMapPinsForceDark } from './mapThemeColors'
import { createMap, getMapStyle } from './utils'

type MapCleanup = (map: mapboxgl.Map) => void

export interface MapInstance {
  containerRef: RefObject<HTMLDivElement | null>
  map: mapboxgl.Map | null
  /** Single owner of every camera move + the "user took over" signal. */
  camera: MapCamera | null
  isLoaded: boolean
  /**
   * The same map and camera for callbacks, which may run long after the render
   * that made them: null before the map exists and once it's been removed.
   */
  mapRef: RefObject<mapboxgl.Map | null>
  cameraRef: RefObject<MapCamera | null>
  /** The style URL the map was last given. */
  appliedStyleRef: RefObject<string | null>
  /**
   * Run something just before the map is removed, while its layers can still be
   * reached. Returns what unregisters it.
   */
  beforeRemove: (cleanup: MapCleanup) => () => void
}

/** Creates the Mapbox map, once per mount, and removes it on unmount. */
export function useMapInstance({
  center,
  zoom,
  styleMode,
  isDark,
  isThemeReady,
}: {
  /** Where the map starts. Later values are ignored: the camera moves it. */
  center: Coordinates
  zoom: number
  styleMode: MapStyleMode
  isDark: boolean
  isThemeReady: boolean
}): MapInstance {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const cameraRef = useRef<MapCamera | null>(null)
  const appliedStyleRef = useRef<string | null>(null)
  const cleanupsRef = useRef<MapCleanup[]>([])
  const initialViewRef = useRef({ center, zoom })

  const [map, setMap] = useState<mapboxgl.Map | null>(null)
  const [camera, setCamera] = useState<MapCamera | null>(null)
  const [isLoaded, setIsLoaded] = useState(false)

  const beforeRemove = useCallback((cleanup: MapCleanup) => {
    cleanupsRef.current.push(cleanup)
    return (): void => {
      cleanupsRef.current = cleanupsRef.current.filter((c) => c !== cleanup)
    }
  }, [])

  // Satellite imagery is dark regardless of the app theme, so force the dark
  // pin/cluster palette there — light-theme (near black) pins are nearly
  // invisible on imagery. Defined BEFORE the effect that creates the map (and
  // useMapStyle's, which switches its style) so the flag is set before any pin
  // image (re)generation they trigger.
  useLayoutEffect(() => {
    setMapPinsForceDark(styleMode === 'satellite')
  }, [styleMode])

  useLayoutEffect(() => {
    if (!isThemeReady || mapRef.current || !containerRef.current) return

    let map: mapboxgl.Map
    try {
      map = createMap({
        container: containerRef.current,
        ...initialViewRef.current,
        theme: isDark ? 'dark' : 'light',
        styleMode,
      })
    } catch (err) {
      console.error('Failed to initialize map:', err)
      return
    }

    const camera = new MapCamera(map)
    mapRef.current = map
    cameraRef.current = camera
    appliedStyleRef.current = getMapStyle(isDark, styleMode)
    setMap(map)
    setCamera(camera)

    const handleLoad = (): void => setIsLoaded(true)
    const handleError = (e: { error?: { message?: string } }): void => {
      const message = e.error?.message ?? ''
      // Mapbox fires this when addInteraction hover paths call getFeatureState
      // on features without a top-level id (e.g. clusters). Harmless noise.
      if (message.includes('feature id parameter must be provided')) return
      console.error('Map error:', message || 'unknown error')
    }
    map.on('load', handleLoad)
    map.on('error', handleError)

    return (): void => {
      camera.destroy()
      cameraRef.current = null
      setCamera(null)

      // Last registered first, like undoing the setup.
      for (const cleanup of [...cleanupsRef.current].reverse()) cleanup(map)

      map.off('load', handleLoad)
      map.off('error', handleError)
      map.remove()
      mapRef.current = null
      appliedStyleRef.current = null
      setMap(null)
      setIsLoaded(false)
    }
    // Once the theme is known, so the map starts on the correct style. Later
    // changes never tear the map down: useMapStyle switches the style in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isThemeReady])

  return {
    containerRef,
    map,
    camera,
    isLoaded,
    mapRef,
    cameraRef,
    appliedStyleRef,
    beforeRemove,
  }
}
