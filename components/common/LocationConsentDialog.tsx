'use client'

import { useState } from 'react'
import { CarFront, MapPin, Ruler } from 'lucide-react'
import { LocationMapIllustration } from './LocationMapIllustration'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useUser } from '@/contexts/UserContext'
import { useSaveSettings } from '@/hooks/useSaveSettings'
import {
  hasAnsweredLocationConsent,
  locationConsentAnswer,
} from '@/lib/userSettings'

/**
 * Asks whether SeaProphet may use the user's location, says what for and what
 * happens to it. Shown once to everyone (LocationConsentPrompt), and again
 * from the locate and directions buttons while tracking is off.
 *
 * Its wording is versioned: if it changes what location is used for or who
 * gets it, bump LOCATION_CONSENT_VERSION so everyone is asked again.
 */
export function LocationConsentDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const { userData } = useUser()
  const { save, isSaving } = useSaveSettings()
  const answered = hasAnsweredLocationConsent(userData.settings)
  const saving = isSaving('locationConsent')

  const allow = (): void => {
    onOpenChange(false)
    // Saving turns tracking on, and the map reacts on its own: it asks the
    // browser for a fix (its permission prompt follows this click) and flies
    // to the user once located, unless they take the map over first.
    void save(
      {
        locationTrackingEnabled: true,
        locationConsent: locationConsentAnswer('allowed'),
      },
      {
        success: 'Location tracking on',
        error: 'Could not turn on location tracking',
      }
    )
  }

  // Only the buttons answer. Closing (×, Escape, a click outside) just closes,
  // and the one-time ask comes back on the next visit.
  const decline = (): void => {
    onOpenChange(false)
    if (answered) return
    void save(
      {
        locationTrackingEnabled: false,
        locationConsent: locationConsentAnswer('declined'),
      },
      {
        success: 'Location tracking off',
        error: 'Could not save your choice',
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden sm:max-w-md">
        <LocationMapIllustration className="-mx-6 -mt-6" />

        <DialogHeader>
          <DialogTitle>Use your location?</DialogTitle>
          <DialogDescription>
            SeaProphet can use your location to:
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2 text-sm">
          <Use icon={MapPin}>Show where you are on the map</Use>
          <Use icon={Ruler}>Show how far each spot is from you</Use>
          <Use icon={CarFront}>Show the drive time to a spot</Use>
        </ul>

        <p className="text-xs text-muted-foreground">
          It stays on your device and is never saved to your account. Mapbox
          gets it only to work out drive times. You can turn this off anytime in
          Settings.
        </p>

        <DialogFooter>
          <Button variant="outline" onClick={decline}>
            Not now
          </Button>
          <Button onClick={allow} disabled={saving}>
            {saving ? (
              <>
                <Spinner />
                Saving…
              </>
            ) : (
              'Allow location'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Use({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <li className="flex items-center gap-2.5">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      {children}
    </li>
  )
}

/**
 * The one-time ask: open until the user answers the current version of the
 * location dialog, for existing users and new ones alike. Mount it once the
 * map has loaded, so it isn't the first thing on a blank screen.
 */
export function LocationConsentPrompt(): React.JSX.Element | null {
  const { userData } = useUser()
  // Closed without an answer: hidden until the next visit.
  const [closed, setClosed] = useState(false)
  if (closed || hasAnsweredLocationConsent(userData.settings)) return null
  return (
    <LocationConsentDialog
      open
      onOpenChange={(open) => {
        if (!open) setClosed(true)
      }}
    />
  )
}
