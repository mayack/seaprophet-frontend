'use client'

import { useSyncExternalStore } from 'react'

// Nothing to subscribe to: being in the browser never changes.
const subscribe = (): (() => void) => () => {}

/**
 * False on the server and while hydrating, true once in the browser. React
 * re-renders after hydration on its own, so no effect or state is needed, and
 * a component mounted later in the browser gets true straight away.
 */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )
}
