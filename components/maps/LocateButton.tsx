'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { CONFIG } from '@/constants/config'
import { useSaveSettings } from '@/hooks/useSaveSettings'
import { Locate, LocateFixed, LocateOff } from './icons'
import { MapControlButton } from './MapControlButton'
import {
  getLocationButtonAction,
  getLocationButtonLabel,
  type LocationState,
} from './utils'

interface LocateButtonProps {
  /** Settings → Location. Off: the button asks for consent instead. */
  trackingEnabled: boolean
  locationState: LocationState
  retryCount: number
  onRecenter: () => void
  onRequestLocation: () => void
}

/**
 * Shows where the user is. Always there: with tracking off it's muted, and
 * clicking it asks for consent rather than silently doing nothing.
 */
export function LocateButton({
  trackingEnabled,
  locationState,
  retryCount,
  onRecenter,
  onRequestLocation,
}: LocateButtonProps): React.JSX.Element {
  const [showConsent, setShowConsent] = useState(false)

  const handleClick = (): void => {
    if (!trackingEnabled) {
      setShowConsent(true)
      return
    }
    const action = getLocationButtonAction(locationState)
    if (action === 'recenter') onRecenter()
    if (action === 'request') onRequestLocation()
  }

  return (
    <>
      <MapControlButton
        position="top"
        label={
          trackingEnabled
            ? getLocationButtonLabel({
                state: locationState,
                retryCount,
                maxRetries: CONFIG.map.location.maxRetries,
              })
            : 'Enable location tracking'
        }
        disabled={trackingEnabled && locationState === 'loading'}
        onClick={handleClick}
      >
        {trackingEnabled ? (
          <LocationIcon state={locationState} />
        ) : (
          <Locate className="text-muted-foreground" />
        )}
      </MapControlButton>
      <LocationConsentDialog open={showConsent} onOpenChange={setShowConsent} />
    </>
  )
}

function LocationIcon({ state }: { state: LocationState }): React.JSX.Element {
  switch (state) {
    case 'loading':
      return <Locate className="animate-spin" />
    case 'centered':
      return <LocateFixed className="text-blue-500" />
    case 'off-center':
      return <Locate className="text-blue-500" />
    case 'error':
    case 'permission-denied':
      return <LocateOff className="text-red-500" />
    case 'idle':
      return <Locate />
  }
}

function LocationConsentDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const { save, isSaving } = useSaveSettings()
  const isEnabling = isSaving('locationTrackingEnabled')

  const handleEnable = (): void => {
    onOpenChange(false)
    // Just flip the toggle. The map reacts on its own: useUserLocation arms a recenter
    // when tracking turns on and UserContext fetches a fresh fix, so the camera
    // flies to the user once located — unless they take the map over first.
    void save(
      { locationTrackingEnabled: true },
      {
        success: 'Location tracking on',
        error: 'Could not enable location tracking',
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Locate className="size-4 shrink-0" />
            Enable location tracking?
          </DialogTitle>
          <DialogDescription>
            Allow SeaProphet to use your location to show where you are on the
            map and surface spots near you. You can turn this off anytime in
            Settings.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Not now
          </DialogClose>
          <Button onClick={handleEnable} disabled={isEnabling}>
            {isEnabling ? (
              <>
                <Spinner />
                Enabling…
              </>
            ) : (
              'Enable'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
