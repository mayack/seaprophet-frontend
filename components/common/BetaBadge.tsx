import React from 'react'
import { Badge } from '@/components/ui/badge'

/** Small muted "Beta" tag, shown beside the title of an unfinished feature. */
export function BetaBadge(): React.JSX.Element {
  return (
    <Badge
      variant="secondary"
      className="h-4 px-1.5 text-[10px] text-muted-foreground"
    >
      Beta
    </Badge>
  )
}
