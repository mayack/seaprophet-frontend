'use client'

import React from 'react'
import { useTopBar } from '@/contexts/TopBarContext'

/**
 * The map shell's full-screen frame. fixed inset-0 fills the real visible
 * viewport without viewport units — Chrome on iOS can't keep dvh in sync with
 * its toolbars. It also sets --top-bar-h (0px while the bar is hidden) for the
 * bar itself and the fixed spot panel.
 */
export function MapShellFrame({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const { topBarPx } = useTopBar()

  return (
    <div
      className="fixed inset-0"
      style={{ '--top-bar-h': `${topBarPx}px` } as React.CSSProperties}
    >
      {children}
    </div>
  )
}
