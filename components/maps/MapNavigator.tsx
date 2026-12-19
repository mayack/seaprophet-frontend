'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import 'mapbox-gl/dist/mapbox-gl.css'
import { usePathname } from 'next/navigation'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import { FavoritesMenu } from '@/components/common/FavoritesMenu'
import { LocationConsentPrompt } from '@/components/common/LocationConsentDialog'
import { UserMenu } from '@/components/common/UserMenu'
import { MultiviewsMenu } from '@/components/multiviews/MultiviewsMenu'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CONFIG } from '@/constants/config'
import { LAYOUT } from '@/constants/layout'
import { normalizeUserUnits } from '@/constants/units'
import { useHomeSpot } from '@/contexts/HomeSpotContext'
import {
  useNowConditions,
  useNowConditionsLoaded,
} from '@/contexts/NowConditionsContext'
import { useSpotPanel } from '@/contexts/SpotPanelContext'
import { useTopBar } from '@/contexts/TopBarContext'
import { useUser } from '@/contexts/UserContext'
import { useBreakpoint } from '@/hooks/useBreakpoint'
import { SPOT_PANEL } from '@/constants/spotPanel'
import { useMapInitialCenter } from '@/hooks/useMapInitialCenter'
import { useMapSpots } from '@/hooks/useMapSpots'
import {
  getRememberedMapView,
  useMapViewMemory,
} from '@/hooks/useMapViewMemory'
import { useSpotCamera } from '@/hooks/useSpotCamera'
import { useSpotNavigation } from '@/hooks/useSpotNavigation'
import { getHomeSpot } from '@/lib/homeSpot'
import { getSpotIdFromRoute } from '@/lib/spotNavigation'
import { normalizeUserSettings } from '@/lib/userSettings'
import { cn } from '@/lib/utils'
import { HomeSpotEditBar } from './HomeSpotEditBar'
import { LayersBar } from './LayersBar'
import { MapControls, MapViewControls } from './MapControls'
import { syncActiveSpotPinState } from './spotClusters'
import { useHomeSpotEditing } from './useHomeSpotEditing'
import { useMapbox } from './useMapbox'
import { useMapLayer } from './useMapLayer'
import { spotsCache } from './utils'
import { ViewportSpotsCarousel } from './ViewportSpotsCarousel'

/**
 * The map screen: one map instance, and everything floating over it. It decides
 * what shows when; the pieces themselves live next to it.
 */
export function MapNavigator(): React.JSX.Element {
  const spotPanel = useSpotPanel()
  const { openSpot, isSpotOpen } = useSpotNavigation()
  const { userData } = useUser()
  const { isEditing, cancelEdit } = useHomeSpot()
  const { isSpotPanelDesktop: isDesktop, width: viewportWidth } =
    useBreakpoint()
  // Below sm the cards have no arrows (dragged instead): tighter gaps.
  const isCompact =
    viewportWidth > 0 && viewportWidth < SPOT_PANEL.breakpoints.sm
  const barGapPx = isCompact ? LAYOUT.compactGapPx : LAYOUT.barAboveCardsGapPx
  const pathname = usePathname()
  const directSpotId = getSpotIdFromRoute(pathname)
  const isDirectSpotLink = directSpotId !== null
  const directSpotCenter = useMemo((): [number, number] | null => {
    if (!directSpotId) return null

    const cachedDirectSpot = spotsCache.getSpot(directSpotId)
    if (!cachedDirectSpot) return null

    return [cachedDirectSpot.location.long, cachedDirectSpot.location.lat]
  }, [directSpotId])

  // Resolved home spot (stored or Peniche fallback) — also anchors the map when
  // there's no live location / remembered view.
  const homeSpot = useMemo(
    () => getHomeSpot(userData.settings),
    [userData.settings]
  )

  // Settings-driven map behavior: location tracking opt-out (whether the map
  // requests/shows the user's location at all) and the base map style, both
  // managed in Settings.
  const { locationTrackingEnabled, mapStyleMode } = useMemo(
    () => normalizeUserSettings(userData.settings),
    [userData.settings]
  )

  // The layers' colours clash with satellite imagery, so while one is on the
  // map switches to the mono (Minimal) style, then back to the user's.
  const isLayerOn = useTopBar().activeLayer !== null
  const shownMapStyleMode = isLayerOn ? 'default' : mapStyleMode

  const { initialView, mapInitCenter } = useMapInitialCenter(
    getRememberedMapView(),
    userData.latitude,
    userData.longitude,
    {
      preferCenter: directSpotCenter,
      ignoreUserLocation: isDirectSpotLink,
      fallbackCenter: [homeSpot.longitude, homeSpot.latitude],
    }
  )

  const handleSpotClick = useCallback(
    (spot: SpotSummary) => {
      openSpot({
        id: spot.id,
        lng: spot.location.long,
        lat: spot.location.lat,
        name: spot.name,
      })
    },
    [openSpot]
  )

  const {
    mapRef,
    map,
    camera,
    isLoaded,
    updateSpotLayers,
    zoomIn,
    zoomOut,
    locationState,
    requestUserLocation,
    recenterToUser,
    retryCount,
  } = useMapbox({
    center: mapInitCenter,
    zoom: initialView?.zoom ?? CONFIG.map.defaults.zoom,
    showUserLocation: locationTrackingEnabled,
    skipInitialFlyTo: initialView !== null || isSpotOpen || isDirectSpotLink,
    skipAutoUserLocation: isDirectSpotLink,
    onSpotClick: handleSpotClick,
    styleMode: shownMapStyleMode,
  })

  // Mobile sheet fully open: it covers the map, so the layers bar hides and
  // the particles pause until it's dragged down or closed.
  const mapTouchBlocked =
    !isDesktop && isSpotOpen && spotPanel.mobileSheetSnap === 'expanded'

  const mapLayer = useMapLayer(map, isLoaded, mapTouchBlocked)
  const { activeLayer, setActiveLayer } = mapLayer

  const activeSpot = spotPanel.activeSpot

  const mobileBottomInset = spotPanel.mobileBottomInset

  // Hidden while placing the home spot (its instruction banner sits where the
  // bar does on desktop) and behind a fully expanded mobile sheet.
  const showLayersBar = activeLayer !== null && !isEditing && !mapTouchBlocked

  // Just above whatever covers the bottom of the map — the spot cards, or
  // the spot sheet while a spot is open: where the layers bar sits.
  const [cardsHeight, setCardsHeight] = useState(0)
  // The desktop spot panel is open: the bar sits beside it, at the bottom
  // (the cards under it are hidden).
  const besidePanel = isDesktop && isSpotOpen
  // Until the sheet reports its height (just after a spot opens, or as it
  // closes), stay on the cards' height rather than dropping to 0 — so the bar
  // moves once, from the cards to the sheet, instead of dipping in between.
  // The same gap above the cards and the sheet, with the cards' arrows
  // (sm up) inside it.
  const layersBarBottomPx = besidePanel
    ? LAYOUT.edgePx
    : isSpotOpen && mobileBottomInset !== null
      ? mobileBottomInset + barGapPx
      : cardsHeight > 0
        ? cardsHeight + barGapPx
        : LAYOUT.topBarGapPx
  // Reference point for spot-card distances: the live GPS fix when we have it,
  // otherwise the home spot — so distances still show with location disabled.
  const distanceOrigin = useMemo(() => {
    if (userData.latitude !== undefined && userData.longitude !== undefined) {
      return { latitude: userData.latitude, longitude: userData.longitude }
    }
    return { latitude: homeSpot.latitude, longitude: homeSpot.longitude }
  }, [
    userData.latitude,
    userData.longitude,
    homeSpot.latitude,
    homeSpot.longitude,
  ])

  // Current-hour conditions for the spot cards (cache-derived server-side,
  // refreshed every 5 min by the shell's provider; nulls render as dashes).
  const cardUnits = useMemo(
    () => normalizeUserUnits(userData.settings.units),
    [userData.settings.units]
  )
  const nowConditions = useNowConditions()
  const nowConditionsLoaded = useNowConditionsLoaded()

  const { resetFocus } = useSpotCamera({
    camera,
    isLoaded,
    isDesktop,
    isSpotOpen,
    activeSpot,
    mobileBottomInset,
    isDirectSpotLink,
  })

  useEffect(() => {
    if (!map || !isLoaded) return
    spotPanel.registerMapReset({ reset: resetFocus })
    return (): void => {
      spotPanel.registerMapReset(null)
    }
  }, [map, isLoaded, resetFocus, spotPanel])

  const { isLoading, visibleSpots } = useMapSpots({
    map,
    isLoaded,
    activeSpotId: activeSpot?.id ?? null,
    userLocation: distanceOrigin,
    updateSpotLayers,
  })

  useMapViewMemory(map)

  useEffect(() => {
    if (!map || !isLoaded) return
    syncActiveSpotPinState(map, activeSpot?.id ?? null)
  }, [map, isLoaded, activeSpot?.id])

  const goToHomeSpot = useCallback((): void => {
    // Home is a deliberate user move → takeover (cancels any pending auto-fly).
    camera?.flyToHome([homeSpot.longitude, homeSpot.latitude])
  }, [camera, homeSpot.longitude, homeSpot.latitude])

  const {
    overlay: homeSpotOverlay,
    isSaving: isSavingHome,
    saveHomeSpot,
  } = useHomeSpotEditing({ map, isLoaded, homeSpot, visibleSpots })

  return (
    <div className="flex h-full flex-col">
      <div className="relative min-h-0 flex-1 bg-muted">
        <div
          ref={mapRef}
          className={cn('size-full', mapTouchBlocked && 'pointer-events-none')}
        />

        {homeSpotOverlay}

        {/* Asked once (until answered), after the map has loaded. */}
        {isLoaded && <LocationConsentPrompt />}

        <LayersBar
          mapLayer={mapLayer}
          visible={showLayersBar}
          isEditing={isEditing}
          bottomPx={layersBarBottomPx}
          besidePanel={besidePanel}
        />

        {!isEditing && (
          <TooltipProvider>
            <MapControls
              activeLayer={activeLayer}
              setActiveLayer={setActiveLayer}
              isLoading={isLoading}
            />

            {/* The right-hand column: the account bar, then the buttons that
                move the map, right edges lined up. */}
            <div className="absolute top-4 right-4 flex flex-col items-end gap-3">
              {/* One pill: Multiview, Favorites, then the avatar. The menus
                  open below it, lined up with its right edge (see
                  ALIGN_OFFSET_PX in each menu). Twice the column's gap below
                  it, so it reads apart from the map's buttons. */}
              {userData?.username && (
                <div className="mb-3 flex flex-row items-center gap-1 rounded-full bg-popover p-1 shadow-sm ring-1 ring-foreground/10">
                  <MultiviewsMenu />
                  <FavoritesMenu />
                  <UserMenu user={userData} />
                </div>
              )}
              {/* Right edges lined up with the bar's, the same inset from
                  the screen's edge (right-4). Faded out while a spot is open,
                  like the nearby spots: the panel or sheet takes over. */}
              <div
                inert={isSpotOpen}
                className={cn(
                  'flex flex-col gap-3 transition-opacity duration-300 motion-reduce:transition-none',
                  isSpotOpen && 'pointer-events-none opacity-0'
                )}
              >
                <MapViewControls
                  onZoomIn={zoomIn}
                  onZoomOut={zoomOut}
                  locationTrackingEnabled={locationTrackingEnabled}
                  locationState={locationState}
                  retryCount={retryCount}
                  onRecenter={recenterToUser}
                  onRequestLocation={requestUserLocation}
                  onGoHome={goToHomeSpot}
                />
              </div>
            </div>
          </TooltipProvider>
        )}

        {!isEditing && (
          <ViewportSpotsCarousel
            spots={visibleSpots}
            visible={!isSpotOpen}
            onSelectSpot={handleSpotClick}
            onCardsHeightChange={setCardsHeight}
            conditions={nowConditions}
            conditionsLoading={!nowConditionsLoaded}
            units={cardUnits}
          />
        )}

        {isEditing && (
          <HomeSpotEditBar
            isSaving={isSavingHome}
            onCancel={cancelEdit}
            onSave={() => void saveHomeSpot()}
          />
        )}
      </div>
    </div>
  )
}
