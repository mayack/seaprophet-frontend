'use client'

import { SpotSummary } from '@/api/sargo/interfaces/spot'
import { SearchX, ChevronLeft, ChevronRight } from 'lucide-react'
import { EmptyState } from './EmptyState'
import useEmblaCarousel from 'embla-carousel-react'
import { Button } from '@/components/ui/button'
import { useSpotNavigation } from '@/hooks/useSpotNavigation'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { SpotSummaryCard } from '@/components/spot/SpotSummaryCard'
import {
  useNowConditions,
  useNowConditionsLoaded,
} from '@/contexts/NowConditionsContext'
import { useUser } from '@/contexts/UserContext'
import { normalizeUserUnits } from '@/constants/units'
import { NO_TOUCH_QUERY } from '@/lib/pointerCapabilities'

interface SpotsNearbyProps {
  spots: SpotSummary[]
  maxDistance: number
  title: string
  className?: string
}

/**
 * "Spots nearby" carousel for the spot panel — 2 cards below sm, 3 from sm up.
 */
export function SpotsNearby({
  className,
  spots,
  maxDistance,
  title,
}: SpotsNearbyProps): React.JSX.Element {
  const { openSpot } = useSpotNavigation()
  const { userData } = useUser()
  const units = useMemo(
    () => normalizeUserUnits(userData.settings.units),
    [userData.settings.units]
  )
  // Shared with the map cards (one poller in MapLayoutShell).
  const nowConditions = useNowConditions()
  const nowConditionsLoaded = useNowConditionsLoaded()
  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: 'start',
    containScroll: 'keepSnaps',
    // A mouse scrolls with the arrows; a finger drags the strip, so dragging
    // only stops where there's no touchscreen at all.
    breakpoints: {
      [NO_TOUCH_QUERY]: { watchDrag: false },
    },
  })
  const [canPrev, setCanPrev] = useState(false)
  const [canNext, setCanNext] = useState(false)

  const updateState = useCallback((): void => {
    if (!emblaApi) return
    setCanPrev(emblaApi.canScrollPrev())
    setCanNext(emblaApi.canScrollNext())
  }, [emblaApi])

  useEffect(() => {
    if (!emblaApi) return
    emblaApi.on('select', updateState)
    emblaApi.on('reInit', updateState)
    const raf = requestAnimationFrame(updateState)
    return (): void => {
      cancelAnimationFrame(raf)
      emblaApi.off('select', updateState)
      emblaApi.off('reInit', updateState)
    }
  }, [emblaApi, updateState])

  const scrollPrev = useCallback((): void => emblaApi?.scrollPrev(), [emblaApi])
  const scrollNext = useCallback((): void => emblaApi?.scrollNext(), [emblaApi])
  const showControls = canPrev || canNext

  return (
    <div className={className}>
      <div className="mb-0.5 flex min-h-6 items-center justify-between px-4 sm:mb-2 sm:px-6">
        <h2 className="grow text-sm font-semibold sm:text-base">{title}</h2>
        {spots.length > 0 && showControls && (
          <div className="hidden shrink-0 rounded-md bg-background shadow-xs ring-1 ring-border dark:bg-transparent mouse:flex">
            <Button
              variant="outline"
              size="icon-xs"
              onClick={scrollPrev}
              disabled={!canPrev}
              aria-label="Previous nearby spots"
              className="rounded-r-none border-0 shadow-none ring-0 disabled:text-foreground/30 disabled:opacity-100"
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-xs"
              onClick={scrollNext}
              disabled={!canNext}
              aria-label="Next nearby spots"
              className="rounded-l-none border-0 shadow-none ring-0 disabled:text-foreground/30 disabled:opacity-100"
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      {spots.length === 0 ? (
        <div className="px-4 sm:mt-1 sm:px-6">
          <EmptyState
            icon={SearchX}
            title="No spots found"
            description={`No surf spots found within ${maxDistance}km.`}
          />
        </div>
      ) : (
        <div className="relative">
          <div className="embla overflow-hidden px-4 sm:px-6" ref={emblaRef}>
            <div className="embla__container flex gap-2 pt-1 pb-2">
              {spots.map((spot) => (
                <div
                  key={spot.id}
                  className="embla__slide min-w-0 flex-[0_0_calc(50%-0.25rem)] sm:flex-[0_0_calc(33.333%-0.334rem)]"
                >
                  <SpotSummaryCard
                    spot={spot}
                    conditions={nowConditions[String(spot.id)] ?? null}
                    conditionsLoading={!nowConditionsLoaded}
                    units={units}
                    interactive
                    onSelect={(selectedSpot) =>
                      openSpot({
                        id: selectedSpot.id,
                        lng: selectedSpot.location.long,
                        lat: selectedSpot.location.lat,
                        name: selectedSpot.name,
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-background to-transparent md:w-6" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-background to-transparent md:w-6" />
        </div>
      )}
    </div>
  )
}
