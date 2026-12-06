'use client'

import React, { useState } from 'react'
import { Check, Layers, Waves, Wind, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { MapLayer } from '@/contexts/TopBarContext'
import { cn } from '@/lib/utils'

/** The map's forecast layers, in menu order. */
export const MAP_LAYERS: ReadonlyArray<{
  layer: MapLayer
  label: string
  Icon: LucideIcon
}> = [
  { layer: 'wind', label: 'Wind', Icon: Wind },
  { layer: 'swell', label: 'Swell', Icon: Waves },
]

interface LayersMenuProps {
  activeLayer: MapLayer | null
  setActiveLayer: (layer: MapLayer | null) => void
}

/**
 * Layers button in the map toolbar. Opens a menu beside it to pick a layer;
 * picking the one that's on turns it off. The button's icon glows blue
 * (matching the locate button) while a layer is on.
 */
export function LayersMenu({
  activeLayer,
  setActiveLayer,
}: LayersMenuProps): React.JSX.Element {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  variant="elevated"
                  size="icon-sm"
                  aria-label="Layers"
                  className="rounded-md shadow-none ring-0"
                />
              }
            />
          }
        >
          <Layers className={cn(activeLayer && 'text-blue-500')} />
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={12}>
          Layers
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={12}
        className="w-34 gap-0 p-1"
      >
        {MAP_LAYERS.map(({ layer, label, Icon }) => {
          const isActive = activeLayer === layer
          return (
            <Button
              key={layer}
              variant="ghost"
              size="sm"
              aria-pressed={isActive}
              onClick={() => {
                setActiveLayer(isActive ? null : layer)
                setOpen(false)
              }}
              className="w-full justify-start gap-2"
            >
              <Icon className={cn('size-3.5', isActive && 'text-blue-500')} />
              {label}
              {isActive && <Check className="ml-auto" aria-hidden />}
            </Button>
          )
        })}
      </PopoverContent>
    </Popover>
  )
}
