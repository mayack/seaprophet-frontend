'use client'

import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Heart } from 'lucide-react'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import React from 'react'
import { Button } from '@/components/ui/button'
import { useUser } from '@/contexts/UserContext'
import { useToggleFavorite } from '@/hooks/useToggleFavorite'
import { cn } from '@/lib/utils'
import type { LocationInfo } from '@/api/sargo/interfaces/spot'

interface SpotDetailHeaderProps {
  spotName: string
  spotId?: number
  locationPath?: LocationInfo
  className?: string
}

export function SpotDetailHeader({
  spotName,
  spotId,
  locationPath,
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
    </div>
  )
}
