'use client'

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react'
import { LAYOUT } from '@/constants/layout'

/** The animated map layers the top bar switches between. */
export type MapLayer = 'wind' | 'swell'

/**
 * The bar above the map. It holds the layer picker and the timeline and
 * shows only while a layer is on, so the active layer lives here:
 * MapNavigator (the bar, the map resize), the fixed spot panel and its JS
 * layout math all read the bar's current height from the same place.
 */
interface TopBarContextValue {
  /** The layer on the map, or null when none is (and the bar is hidden). */
  activeLayer: MapLayer | null
  setActiveLayer: (layer: MapLayer | null) => void
  /** Map toolbar's Layers button: off, or back on with the last layer used. */
  toggleLayers: () => void
  /** Current bar height (px): LAYOUT.topBarPx while shown, 0 while hidden. */
  topBarPx: number
}

const TopBarContext = createContext<TopBarContextValue | null>(null)

export function TopBarProvider({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [activeLayer, setActiveLayerState] = useState<MapLayer | null>(null)
  const lastLayerRef = useRef<MapLayer>('wind')

  const setActiveLayer = useCallback((layer: MapLayer | null): void => {
    if (layer) lastLayerRef.current = layer
    setActiveLayerState(layer)
  }, [])

  const toggleLayers = useCallback((): void => {
    setActiveLayerState((current) => (current ? null : lastLayerRef.current))
  }, [])

  const value = useMemo<TopBarContextValue>(
    () => ({
      activeLayer,
      setActiveLayer,
      toggleLayers,
      topBarPx: activeLayer ? LAYOUT.topBarPx : 0,
    }),
    [activeLayer, setActiveLayer, toggleLayers]
  )

  return (
    <TopBarContext.Provider value={value}>{children}</TopBarContext.Provider>
  )
}

export function useTopBar(): TopBarContextValue {
  const context = useContext(TopBarContext)
  if (!context) {
    throw new Error('useTopBar must be used within TopBarProvider')
  }
  return context
}
