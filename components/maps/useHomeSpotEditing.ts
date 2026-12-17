'use client'

import { useCallback, useEffect, useState } from 'react'
import type mapboxgl from 'mapbox-gl'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import { useHomeSpot } from '@/contexts/HomeSpotContext'
import { useSaveSettings } from '@/hooks/useSaveSettings'
import { useSpotNavigation } from '@/hooks/useSpotNavigation'
import type { ResolvedHomeSpot } from '@/lib/homeSpot'
import { reverseGeocode } from '@/lib/reverseGeocode'
import {
  SPOTS_CLUSTERS_LAYER_ID,
  SPOTS_UNCLUSTERED_LAYER_ID,
} from './spotClusters'
import { useHomeSpotMarker } from './useHomeSpotMarker'
import { USER_LOCATION_LAYER_ID } from './utils'

/** Closest zoom set-home mode opens at, so the marker is easy to place. */
const EDIT_MIN_ZOOM = 12

/** What set-home mode hides, leaving just the home marker. */
const HIDDEN_LAYER_IDS = [
  SPOTS_CLUSTERS_LAYER_ID,
  SPOTS_UNCLUSTERED_LAYER_ID,
  USER_LOCATION_LAYER_ID,
]

interface UseHomeSpotEditingOptions {
  map: mapboxgl.Map | null
  isLoaded: boolean
  homeSpot: ResolvedHomeSpot
  /** The pins on the map: new ones are hidden too while editing. */
  visibleSpots: SpotSummary[]
}

interface UseHomeSpotEditingReturn {
  /** The home marker's overlay, for the map's React tree. */
  overlay: React.ReactNode
  isSaving: boolean
  /** Save where the marker was dragged to, and leave set-home mode. */
  saveHomeSpot: () => Promise<void>
}

/** The home spot on the map: its marker, and set-home mode. */
export function useHomeSpotEditing({
  map,
  isLoaded,
  homeSpot,
  visibleSpots,
}: UseHomeSpotEditingOptions): UseHomeSpotEditingReturn {
  const { isEditing, beginEdit, finishEdit } = useHomeSpot()
  const { isSpotOpen, closeSpot } = useSpotNavigation()
  const { save } = useSaveSettings()
  const [isSaving, setIsSaving] = useState(false)

  const { editPositionRef, overlay } = useHomeSpotMarker({
    map,
    isLoaded,
    longitude: homeSpot.longitude,
    latitude: homeSpot.latitude,
    name: homeSpot.name,
    isEditing,
    onRequestEdit: useCallback(() => beginEdit('map'), [beginEdit]),
  })

  // Entering set-home mode takes over the whole screen, so close any open spot
  // card. Skip the camera restore — the edit-framing flyTo below owns the
  // camera, and restoring would fight it.
  useEffect(() => {
    if (isEditing && isSpotOpen) closeSpot({ resetCamera: false })
  }, [isEditing, isSpotOpen, closeSpot])

  // Frame the home spot when entering set-home mode so the draggable marker is
  // centered and visible. Reset padding too, in case a just-closed spot card
  // left the camera offset.
  useEffect(() => {
    if (!isEditing || !map || !isLoaded) return
    map.flyTo({
      center: [homeSpot.longitude, homeSpot.latitude],
      zoom: Math.max(map.getZoom(), EDIT_MIN_ZOOM),
      padding: { top: 0, bottom: 0, left: 0, right: 0 },
      duration: 800,
      essential: true,
    })
    // Fly once on entering edit mode; deliberately not reacting to coord changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, map, isLoaded])

  // Clear the map to "just the home heart" while editing: hide spot pins and the
  // user-location dot, restore them on exit.
  useEffect(() => {
    if (!map || !isLoaded) return
    const visibility = isEditing ? 'none' : 'visible'
    for (const id of HIDDEN_LAYER_IDS) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visibility)
      }
    }
  }, [isEditing, map, isLoaded, visibleSpots])

  const saveHomeSpot = useCallback(async (): Promise<void> => {
    const pos = editPositionRef.current
    if (!pos || isSaving) return

    setIsSaving(true)
    const resolvedName = await reverseGeocode(pos.lng, pos.lat)

    // Moves the marker at once, so edit mode can end before the save does.
    const saved = save(
      {
        homeSpot: {
          longitude: pos.lng,
          latitude: pos.lat,
          name: resolvedName ?? undefined,
        },
      },
      { success: 'Home spot updated', error: 'Could not save your home spot' }
    )
    finishEdit()
    await saved
    setIsSaving(false)
  }, [editPositionRef, isSaving, save, finishEdit])

  return { overlay, isSaving, saveHomeSpot }
}
