'use client'

import { useLayoutEffect } from 'react'
import type mapboxgl from 'mapbox-gl'
import type { MapInstance } from './useMapInstance'
import { switchMapStyle } from './utils'

/** Switches the map's base style with the theme and the user's choice. */
export function useMapStyle(
  { mapRef, isLoaded, appliedStyleRef }: MapInstance,
  mapStyle: string,
  /** A new style wipes every layer and source: put them back. */
  restoreLayers: (map: mapboxgl.Map) => void
): void {
  useLayoutEffect(() => {
    const map = mapRef.current
    if (!map || !isLoaded) return

    const handleStyleLoad = (): void => restoreLayers(map)
    map.on('style.load', handleStyleLoad)

    if (appliedStyleRef.current !== mapStyle) {
      switchMapStyle(map, mapStyle, true)
      appliedStyleRef.current = mapStyle
    }

    return (): void => {
      map.off('style.load', handleStyleLoad)
    }
  }, [mapRef, appliedStyleRef, mapStyle, isLoaded, restoreLayers])
}
