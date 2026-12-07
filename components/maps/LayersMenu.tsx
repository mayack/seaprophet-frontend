'use client'

import React, { useState } from 'react'
import { Check, Layers, Waves, Wind, type LucideIcon } from 'lucide-react'
import { BetaBadge } from '@/components/common/BetaBadge'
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
import { useBreakpoint } from '@/hooks/useBreakpoint'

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
 * The menu's label and layers: picking a layer turns it on, picking the one that's
 * on turns it off. `onPick` runs after either, to close the menu.
 */
function LayerOptions({
  activeLayer,
  setActiveLayer,
  onPick,
}: LayersMenuProps & { onPick: () => void }): React.JSX.Element {
  return (
    <>
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-muted-foreground">
        Layers
        <BetaBadge />
      </div>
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
              onPick()
            }}
            className="w-full justify-start gap-2"
          >
            <Icon className={cn('size-3.5', isActive && 'text-blue-500')} />
            {label}
            {isActive && <Check className="ml-auto" aria-hidden />}
          </Button>
        )
      })}
    </>
  )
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
        <LayerOptions
          activeLayer={activeLayer}
          setActiveLayer={setActiveLayer}
          onPick={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  )
}

/**
 * The layer's icon in the layers bar: opens the same menu as the toolbar's
 * Layers button, to switch layers from the bar. Opens away from the
 * screen edge the bar sits on: below it on desktop (top), above it on
 * mobile (bottom).
 */
export function LayerSwitcher({
  activeLayer,
  setActiveLayer,
  Icon,
}: LayersMenuProps & { Icon: LucideIcon }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  // The bar moves to the top of the map at the same breakpoint.
  const { isSpotPanelDesktop: barOnTop } = useBreakpoint()

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-circle-sm"
            aria-label="Switch layer"
            className="-mr-2 shrink-0"
          />
        }
      >
        <Icon className="size-4 text-blue-500" />
      </PopoverTrigger>
      <PopoverContent
        side={barOnTop ? 'bottom' : 'top'}
        align="start"
        sideOffset={8}
        className="w-34 gap-0 p-1"
      >
        <LayerOptions
          activeLayer={activeLayer}
          setActiveLayer={setActiveLayer}
          onPick={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  )
}
