'use client'

import { useCallback, useEffect } from 'react'
import { spotsCache } from '@/components/maps/utils'
import { useSpotPanel } from '@/contexts/SpotPanelContext'
import {
  getSpotIdFromRoute,
  syncSpotUrl,
  type SpotNavTarget,
} from '@/lib/spotNavigation'

/**
 * Map spot panel API. Opens/closes are pure client state + URL sync.
 * No Next.js router calls, so the map shell never remounts (see
 * lib/spotNavigation.ts).
 */
export function useSpotNavigation(): {
  isSpotOpen: boolean
  openSpot: (spot: SpotNavTarget) => void
  closeSpot: (options?: { resetCamera?: boolean }) => void
} {
  const spotPanel = useSpotPanel()
  const activeSpot = spotPanel.activeSpot

  const isSpotOpen = activeSpot !== null

  const openSpot = useCallback(
    (spot: SpotNavTarget): void => {
      if (activeSpot?.id === spot.id) return
      spotPanel.setActiveSpot(spot)
      syncSpotUrl(spot.id)
    },
    [spotPanel, activeSpot?.id]
  )

  const closeSpot = useCallback(
    ({ resetCamera = true }: { resetCamera?: boolean } = {}): void => {
      // Skip the camera restore when the caller is handing the camera to
      // something else (e.g. entering set-home mode, which flies to the home
      // spot) — otherwise the restore animation fights that move.
      if (resetCamera) spotPanel.clearMapFocus()
      spotPanel.clearPanelState()
      syncSpotUrl(null)
    },
    [spotPanel]
  )

  return { isSpotOpen, openSpot, closeSpot }
}

/**
 * Follows the browser's back/forward buttons: opens the spot in the URL, or
 * closes the panel. Mounted once, by the spot panel (useSpotPanelController).
 */
export function useSpotHistorySync(): void {
  const { setActiveSpot, clearPanelState } = useSpotPanel()

  useEffect(() => {
    const onPopState = (): void => {
      const id = getSpotIdFromRoute(window.location.pathname)
      if (!id) {
        clearPanelState()
        return
      }

      const cached = spotsCache.getSpot(id)
      if (!cached?.location) return

      setActiveSpot({
        id,
        lng: cached.location.long,
        lat: cached.location.lat,
        name: cached.name,
      })
    }

    window.addEventListener('popstate', onPopState)
    return (): void => window.removeEventListener('popstate', onPopState)
  }, [setActiveSpot, clearPanelState])
}
