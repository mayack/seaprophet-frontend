'use client'

import { SearchSpots } from '@/components/spot/SearchSpots'
import { CONFIG } from '@/constants/config'
import type { MapLayer } from '@/contexts/TopBarContext'
import { HouseHeart, Loader2, Minus, Plus } from './icons'
import { LayerToggles } from './LayerToggles'
import { LocateButton } from './LocateButton'
import { MapControlButton, MapControlGroup } from './MapControlButton'
import type { LocationState } from './utils'

interface MapControlsProps {
  activeLayer: MapLayer | null
  setActiveLayer: (layer: MapLayer | null) => void
  /** The spots are still loading. */
  isLoading: boolean
}

/** The map's left-hand column: search, then the layer toggles. */
export function MapControls({
  activeLayer,
  setActiveLayer,
  isLoading,
}: MapControlsProps): React.JSX.Element {
  return (
    <div className="absolute top-4 left-4 flex flex-col items-start gap-3">
      <SearchSpots />
      <div className="flex w-full flex-col items-center gap-y-3">
        <LayerToggles
          activeLayer={activeLayer}
          setActiveLayer={setActiveLayer}
        />
        {isLoading && (
          <div
            className="flex size-8 items-center justify-center"
            aria-label={CONFIG.map.ui.loadingText}
          >
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>
    </div>
  )
}

interface MapViewControlsProps {
  onZoomIn: () => void
  onZoomOut: () => void
  locationTrackingEnabled: boolean
  locationState: LocationState
  retryCount: number
  onRecenter: () => void
  onRequestLocation: () => void
  onGoHome: () => void
}

/**
 * The buttons that move the map: zoom, then locate and home spot. They sit in
 * the right-hand column, under the account bar (MapNavigator places them).
 */
export function MapViewControls({
  onZoomIn,
  onZoomOut,
  locationTrackingEnabled,
  locationState,
  retryCount,
  onRecenter,
  onRequestLocation,
  onGoHome,
}: MapViewControlsProps): React.JSX.Element {
  return (
    <>
      {/* Touch screens zoom with a pinch, so the buttons only help a mouse. */}
      <MapControlGroup className="pointer-coarse:hidden">
        <MapControlButton label="Zoom in" onClick={onZoomIn}>
          <Plus />
        </MapControlButton>
        <MapControlButton label="Zoom out" onClick={onZoomOut}>
          <Minus />
        </MapControlButton>
      </MapControlGroup>
      <MapControlGroup>
        <LocateButton
          trackingEnabled={locationTrackingEnabled}
          locationState={locationState}
          retryCount={retryCount}
          onRecenter={onRecenter}
          onRequestLocation={onRequestLocation}
        />
        <MapControlButton
          label="Go to your home spot"
          tooltip="Home spot"
          onClick={onGoHome}
        >
          <HouseHeart />
        </MapControlButton>
      </MapControlGroup>
    </>
  )
}
