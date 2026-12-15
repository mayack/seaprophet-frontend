import React from 'react'
import { cn } from '@/lib/utils'

/**
 * The Sea Prophet mark (the favicon's, public/icons/icon.svg), filled with
 * currentColor so it takes the text colour around it. Size it by height; the
 * width follows (287:398).
 */
export function SeaProphetLogo({
  className,
}: {
  className?: string
}): React.JSX.Element {
  return (
    <svg
      viewBox="-143.5 -20 287 397.5"
      fill="currentColor"
      aria-hidden
      className={cn('w-auto', className)}
    >
      <path d="M0 -20L66 90Q43.5 78 19 71.011L25 253C25 276.184 43.794 294.978 66.978 294.978C85.75 294.978 102.24 282.516 107.363 264.456C115.553 235.586 110.343 215.298 104 198Q79.5 208.5 57 224L81 115C108 160 143.5 191 143.5 234C143.5 313.253 79.253 377.5 0 377.5C-79.253 377.5 -143.5 313.253 -143.5 234C-143.5 191 -108 160 -81 115L-57 224Q-79.5 208.5 -104 198C-110.343 215.298 -115.553 235.586 -107.363 264.456C-102.24 282.516 -85.75 294.978 -66.978 294.978C-43.794 294.978 -25 276.184 -25 253L-19 71.011Q-43.5 78 -66 90Z" />
    </svg>
  )
}
