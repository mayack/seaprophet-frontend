import React from 'react'
import { Badge } from '@/components/ui/badge'

/** Small muted "Beta" tag, shown beside the title of an unfinished feature. */
export function BetaBadge(): React.JSX.Element {
  return (
    <Badge variant="secondary" size="sm" className="text-muted-foreground">
      Beta
    </Badge>
  )
}

/**
 * "Beta" in a tooltip, styled like the tooltip's shortcut keys (Kbd, as in
 * Search's ⌘ K). It's marked as one (data-slot="kbd") so the tooltip spaces
 * it the same way; a span, as it isn't keyboard input.
 */
export function TooltipBetaBadge(): React.JSX.Element {
  return (
    <span
      data-slot="kbd"
      className="inline-flex h-5 items-center rounded-xs bg-background/20 px-1 font-sans text-xs font-medium text-background select-none dark:bg-background/10"
    >
      Beta
    </span>
  )
}
