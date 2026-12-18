'use client'

import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { CarFront, Heart } from 'lucide-react'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import React, { useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { useUser } from '@/contexts/UserContext'
import { useToggleFavorite } from '@/hooks/useToggleFavorite'
import { useDriveTime, useIsAppleMobile } from '@/hooks/useDriveTime'
import { LocationConsentDialog } from '@/components/common/LocationConsentDialog'
import { LocationBlockedDialog } from '@/components/common/LocationBlockedDialog'
import { directionsUrl, formatDriveTime, type LatLong } from '@/lib/driveTime'
import { cn } from '@/lib/utils'
import { isLocationTrackingOn } from '@/lib/userSettings'
import type { LocationInfo } from '@/api/sargo/interfaces/spot'

interface SpotDetailHeaderProps {
  spotName: string
  spotId?: number
  locationPath?: LocationInfo
  /** The spot's coordinates, for the directions button. */
  location?: LatLong
  className?: string
}

export function SpotDetailHeader({
  spotName,
  spotId,
  locationPath,
  location,
  className,
}: SpotDetailHeaderProps): React.JSX.Element {
  const { userData } = useUser()
  const { toggle, togglingId } = useToggleFavorite()

  const favorites = userData.settings.favorites || []
  const isFavorite = spotId ? favorites.includes(spotId) : false
  const favoriteLabel = isFavorite
    ? 'Remove from favorites'
    : 'Add to favorites'

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 px-4 pt-2 sm:px-6 sm:pt-4',
        className
      )}
    >
      <div className="space-y-1 sm:space-y-2">
        {locationPath && (
          <Breadcrumb className="flex-1">
            <BreadcrumbList>
              {(locationPath.countryEmoji || locationPath.country) && (
                <>
                  <BreadcrumbItem>
                    <span
                      aria-label={locationPath.country || undefined}
                      className="text-base leading-none"
                    >
                      {locationPath.countryEmoji || locationPath.country}
                    </span>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                </>
              )}
              {locationPath.region && (
                <>
                  <BreadcrumbItem className="hidden sm:block">
                    <span>{locationPath.region}</span>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden sm:block" />
                </>
              )}
              {locationPath.district && (
                <>
                  <BreadcrumbItem className="hidden sm:block">
                    <span>{locationPath.district}</span>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden sm:block" />
                </>
              )}
              {locationPath.municipality && (
                <BreadcrumbItem>
                  <span>{locationPath.municipality}</span>
                </BreadcrumbItem>
              )}
            </BreadcrumbList>
          </Breadcrumb>
        )}
        <h1 className="text-2xl font-bold sm:text-4xl">{spotName}</h1>
      </div>
      {/* Top-aligned with the breadcrumb, so the drive time under the car
          sits inside the header rather than hanging below the title. */}
      <div className="flex shrink-0 items-center gap-2 self-start">
        {spotId && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon-circle"
                    aria-label={favoriteLabel}
                    onClick={() => void toggle({ id: spotId, name: spotName })}
                    disabled={togglingId !== null}
                    className="shrink-0"
                  >
                    <Heart className={cn(isFavorite && 'fill-foreground')} />
                  </Button>
                }
              />
              <TooltipContent className="text-xs leading-none" sideOffset={10}>
                {favoriteLabel}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        {location && <DirectionsButton spotId={spotId} location={location} />}
      </div>
    </div>
  )
}

/**
 * Opens directions to the spot, with the drive time under it. Handles location
 * like the map's locate button: with tracking off it's muted and clicking asks
 * for consent; with the browser blocking location it's faded and clicking
 * explains how to unblock it, since only browser or OS settings can.
 */
function DirectionsButton({
  spotId,
  location,
}: {
  spotId?: number
  location: LatLong
}): React.JSX.Element {
  const { userData, locationBlocked: denied } = useUser()
  const trackingEnabled = isLocationTrackingOn(userData.settings)
  // With tracking off the context drops the coords, so nothing is asked for.
  const seconds = useDriveTime(spotId, location)
  const appleMobile = useIsAppleMobile()
  const [showConsent, setShowConsent] = useState(false)
  const [showBlocked, setShowBlocked] = useState(false)

  const circle = cn(
    buttonVariants({ variant: 'outline', size: 'icon-circle' }),
    'relative'
  )

  let trigger: React.JSX.Element
  if (!trackingEnabled) {
    trigger = (
      <button
        type="button"
        aria-label="Directions"
        aria-haspopup="dialog"
        className={circle}
        onClick={() => setShowConsent(true)}
      >
        <CarFront className="text-muted-foreground" />
      </button>
    )
  } else if (denied) {
    // Faded rather than red; clicking explains how to unblock it.
    trigger = (
      <button
        type="button"
        aria-label="Directions"
        aria-haspopup="dialog"
        className={cn(circle, 'opacity-50')}
        onClick={() => setShowBlocked(true)}
      >
        <CarFront />
      </button>
    )
  } else {
    const href = directionsUrl(
      location,
      appleMobile,
      userData.settings.directionsApp
    )
    trigger = (
      <a
        href={href}
        // An app link (Google Maps on iOS) opens the app, not a new tab.
        target={href.startsWith('https:') ? '_blank' : undefined}
        rel="noopener noreferrer"
        className={circle}
      >
        <span className="sr-only">Directions</span>
        <CarFront />
        {seconds !== null && (
          // Under the circle, out of the flow, so the circle stays level
          // with the heart and the header keeps its height.
          <span className="absolute top-full left-1/2 mt-2 -translate-x-1/2 text-[9px] leading-none font-medium whitespace-nowrap text-muted-foreground tabular-nums">
            {formatDriveTime(seconds)}
          </span>
        )}
      </a>
    )
  }

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger render={trigger} />
          <TooltipContent className="text-xs leading-none" sideOffset={10}>
            Directions
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <LocationConsentDialog open={showConsent} onOpenChange={setShowConsent} />
      <LocationBlockedDialog open={showBlocked} onOpenChange={setShowBlocked} />
    </>
  )
}
