'use client'

import type { NowConditions } from '@/api/polvo/interfaces/now'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import type { UserUnits } from '@/api/sargo/interfaces/user'
import { SpotSummaryCard } from '@/components/spot/SpotSummaryCard'
import { Button } from '@/components/ui/button'
import { NO_TOUCH_QUERY } from '@/lib/pointerCapabilities'
import { cn } from '@/lib/utils'
import useEmblaCarousel from 'embla-carousel-react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'

interface ViewportSpotsCarouselProps {
  spots: SpotSummary[]
  visible: boolean
  onSelectSpot: (spot: SpotSummary) => void
  conditions?: Record<string, NowConditions>
  /** True until conditions first load: cards show skeletons. */
  conditionsLoading?: boolean
  units?: UserUnits
  /** Reports how far the cards' top edges are above the strip's bottom
   *  (px; 0 while it renders nothing). */
  onCardsHeightChange?: (px: number) => void
}

export function ViewportSpotsCarousel({
  spots,
  visible,
  onSelectSpot,
  conditions,
  conditionsLoading = false,
  units,
  onCardsHeightChange,
}: ViewportSpotsCarouselProps): React.JSX.Element | null {
  const rootRef = useRef<HTMLDivElement>(null)
  const cardsRef = useRef<HTMLDivElement>(null)
  const hasSpots = spots.length > 0

  // Let the map stack things above the cards (the layers bar), measured to
  // the cards themselves rather than the strip, so the gap above them is
  // the same with or without the arrows' row (mouse only).
  useEffect(() => {
    if (!onCardsHeightChange) return undefined
    const root = rootRef.current
    const cards = cardsRef.current
    if (!root || !cards) {
      onCardsHeightChange(0)
      return undefined
    }
    const observer = new ResizeObserver(() =>
      onCardsHeightChange(
        root.getBoundingClientRect().bottom - cards.getBoundingClientRect().top
      )
    )
    observer.observe(root)
    return (): void => {
      observer.disconnect()
      onCardsHeightChange(0)
    }
  }, [onCardsHeightChange, hasSpots])

  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: 'start',
    containScroll: 'keepSnaps',
    slidesToScroll: 1,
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
    const frame = requestAnimationFrame(updateState)

    return (): void => {
      cancelAnimationFrame(frame)
      emblaApi.off('select', updateState)
      emblaApi.off('reInit', updateState)
    }
  }, [emblaApi, updateState])

  useEffect(() => {
    emblaApi?.reInit()
    const frame = requestAnimationFrame(updateState)
    return (): void => cancelAnimationFrame(frame)
  }, [emblaApi, spots, updateState])

  const scrollPrev = useCallback((): void => emblaApi?.scrollPrev(), [emblaApi])
  const scrollNext = useCallback((): void => emblaApi?.scrollNext(), [emblaApi])
  const showControls = canPrev || canNext

  if (spots.length === 0) return null

  return (
    <div
      ref={rootRef}
      className={cn(
        'absolute inset-x-0 bottom-0 z-30 transition-opacity duration-300',
        visible
          ? 'pointer-events-auto opacity-100'
          : 'pointer-events-none opacity-0'
      )}
    >
      {/* With a mouse the arrows' row always takes its room, the arrows hidden
          when every card fits, so the strip's height (and the layers bar
          above it) doesn't jump as spots come and go. A touch screen swipes
          the strip instead, so it gets no arrows; a touch laptop gets both. */}
      <div className="hidden justify-end px-4 mouse:flex">
        <div
          className={cn(
            'flex rounded-md shadow-sm ring-1 ring-foreground/10',
            !showControls && 'invisible'
          )}
        >
          <Button
            variant="elevated"
            size="icon-xs"
            onClick={scrollPrev}
            disabled={!canPrev}
            aria-label="Previous visible spots"
            className="rounded-r-none shadow-none ring-0"
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="elevated"
            size="icon-xs"
            onClick={scrollNext}
            disabled={!canNext}
            aria-label="Next visible spots"
            className="rounded-l-none shadow-none ring-0"
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div className="embla overflow-hidden px-4 pt-3 pb-2" ref={emblaRef}>
        <div ref={cardsRef} className="embla__container flex gap-2 pb-2">
          {spots.map((spot) => (
            <div
              key={spot.id}
              className="embla__slide min-w-0 flex-[0_0_calc(50%-0.25rem)] min-[1366px]:!flex-[0_0_calc(20%-0.4rem)] min-[1680px]:!flex-[0_0_calc(16.666%-0.417rem)] min-[1920px]:!flex-[0_0_calc(14.285%-0.429rem)] sm:flex-[0_0_calc(33.333%-0.334rem)] lg:flex-[0_0_calc(25%-0.375rem)]"
            >
              <SpotSummaryCard
                spot={spot}
                variant="elevated"
                interactive
                onSelect={onSelectSpot}
                conditions={
                  conditions ? (conditions[String(spot.id)] ?? null) : undefined
                }
                conditionsLoading={conditionsLoading}
                units={units}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
