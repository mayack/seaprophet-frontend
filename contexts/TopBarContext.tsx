'use client'

import React, { createContext, useContext, useMemo, useState } from 'react'

/** The animated map layers the top bar switches between. */
export type MapLayer = 'wind' | 'swell'

/**
 * The active map layer, picked from the Layers menu in the map
 * toolbar. The layers bar (its timeline) shows only while one is on.
 */
interface TopBarContextValue {
  /** The layer on the map, or null when none is (and the bar is hidden). */
  activeLayer: MapLayer | null
  setActiveLayer: (layer: MapLayer | null) => void
}

const TopBarContext = createContext<TopBarContextValue | null>(null)

export function TopBarProvider({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [activeLayer, setActiveLayer] = useState<MapLayer | null>(null)

  const value = useMemo<TopBarContextValue>(
    () => ({
      activeLayer,
      setActiveLayer,
    }),
    [activeLayer]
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
