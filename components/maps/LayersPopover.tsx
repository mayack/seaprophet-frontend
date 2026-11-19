'use client'

import React from 'react'
import { Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

interface LayersPopoverProps {
  /** Whether a layer is on the map. */
  active: boolean
  onToggle: () => void
}

/**
 * Layers button in the map toolbar. Turns the layer overlay (and the top bar
 * with its picker and timeline) off, or back on with the last layer used;
 * the icon glows blue (matching the locate button) while a layer is on.
 */
export function LayersPopover({
  active,
  onToggle,
}: LayersPopoverProps): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="elevated"
            size="icon-sm"
            aria-label="Layers"
            aria-pressed={active}
            onClick={onToggle}
            className="rounded-md shadow-none ring-0"
          />
        }
      >
        <Layers className={cn(active && 'text-blue-500')} />
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={12}>
        Layers
      </TooltipContent>
    </Tooltip>
  )
}
