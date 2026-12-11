'use client'

import React from 'react'
import { Waves, Wind, type LucideIcon } from 'lucide-react'
import { BetaBadge } from '@/components/common/BetaBadge'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { MapLayer } from '@/contexts/TopBarContext'
import { cn } from '@/lib/utils'

/** The map's forecast layers, top to bottom in the toolbar. */
export const MAP_LAYERS: ReadonlyArray<{
  layer: MapLayer
  label: string
  Icon: LucideIcon
}> = [
  { layer: 'wind', label: 'Wind', Icon: Wind },
  { layer: 'swell', label: 'Swell', Icon: Waves },
]

/**
 * The layers' buttons in the map toolbar, one per layer, grouped like the
 * zoom buttons: pressing one turns its layer on (and any other off),
 * pressing the one that's on turns it off. The one that's on glows blue,
 * like the locate button.
 */
export function LayerToggles({
  activeLayer,
  setActiveLayer,
}: {
  activeLayer: MapLayer | null
  setActiveLayer: (layer: MapLayer | null) => void
}): React.JSX.Element {
  return (
    <div className="flex flex-col rounded-md shadow-sm ring-1 ring-foreground/10">
      {MAP_LAYERS.map(({ layer, label, Icon }, i) => {
        const isActive = activeLayer === layer
        return (
          <Tooltip key={layer}>
            <TooltipTrigger
              render={
                <Button
                  variant="elevated"
                  size="icon-sm"
                  aria-label={label}
                  aria-pressed={isActive}
                  onClick={() => setActiveLayer(isActive ? null : layer)}
                  className={cn(
                    'shadow-none ring-0',
                    i === 0 ? 'rounded-t-md rounded-b-none' : 'rounded-none',
                    i === MAP_LAYERS.length - 1 && 'rounded-b-md'
                  )}
                />
              }
            >
              <Icon className={cn(isActive && 'text-blue-500')} />
            </TooltipTrigger>
            <TooltipContent
              side="right"
              sideOffset={12}
              className="flex items-center gap-1.5"
            >
              {label}
              <BetaBadge />
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
