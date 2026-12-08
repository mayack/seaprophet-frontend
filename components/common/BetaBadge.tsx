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
