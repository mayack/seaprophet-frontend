'use client'

import React from 'react'

/**
 * The map shell's full-screen frame. fixed inset-0 fills the real visible
 * viewport without viewport units — Chrome on iOS can't keep dvh in sync with
 * its toolbars.
 */
export function MapShellFrame({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return <div className="fixed inset-0">{children}</div>
}
