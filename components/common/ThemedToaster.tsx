'use client'

import { useTheme } from 'next-themes'
import { Toaster } from 'sonner'

/**
 * Sonner's toaster in the theme the app is showing. Sonner defaults to light,
 * and its own 'system' option follows the device, which misses the user's
 * choice in settings.
 */
export function ThemedToaster(): React.JSX.Element {
  const { resolvedTheme } = useTheme()
  return <Toaster theme={resolvedTheme === 'dark' ? 'dark' : 'light'} />
}
