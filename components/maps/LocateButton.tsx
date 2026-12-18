'use client'

import { useState } from 'react'
import { LocationConsentDialog } from '@/components/common/LocationConsentDialog'
import { LocationBlockedDialog } from '@/components/common/LocationBlockedDialog'
import { CONFIG } from '@/constants/config'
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
  const [showBlocked, setShowBlocked] = useState(false)

  const handleClick = (): void => {
    if (!trackingEnabled) {
      setShowConsent(true)
      return
    }
    // The site can't ask again once blocked, so explain how to unblock it.
    if (locationState === 'permission-denied') {
      setShowBlocked(true)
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
      <LocationBlockedDialog open={showBlocked} onOpenChange={setShowBlocked} />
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
