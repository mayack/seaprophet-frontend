import React from 'react'
import { cn } from '@/lib/utils'

/**
 * The Sea Prophet mark (the favicon's, public/icons/icon.svg), filled with
 * currentColor so it takes the text colour around it. Size it by height; the
 * width follows (808:918).
 */
export function SeaProphetLogo({
  className,
}: {
  className?: string
}): React.JSX.Element {
  return (
    <svg
      viewBox="223 160.1 808 918"
      fill="currentColor"
      aria-hidden
      className={cn('w-auto', className)}
    >
      <path d="M627 160.1 C594 233 583 336 575 498 C568 639.75 545 777 478 777 C410 777 333 707 333 622 C333 540 399 475 399 402 C399 346 360 317 311 293 C330 319 345 346 345 378 C345 469 223 531 223 664 C223 797 346 854 489 903 C566 929.385 575 959 585 1078.1 H669 C679 959 688 929.385 765 903 C908 854 1031 797 1031 664 C1031 531 909 469 909 378 C909 346 924 319 943 293 C894 317 855 346 855 402 C855 475 921 540 921 622 C921 707 844 777 776 777 C709 777 686 639.75 679 498 C671 336 660 233 627 160.1 Z" />
    </svg>
  )
}
