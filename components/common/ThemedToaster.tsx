'use client'

import { useTheme } from 'next-themes'
import { Toaster } from 'sonner'

/**
 * Sonner's toaster in the theme the app is showing. Sonner defaults to light,
 * and its own 'system' option follows the device, which misses both the
 * user's choice in settings and a theme forced by a view (see useForcedTheme).
 */
export function ThemedToaster(): React.JSX.Element {
  const { resolvedTheme, forcedTheme } = useTheme()
  const theme = forcedTheme ?? resolvedTheme
  return <Toaster theme={theme === 'dark' ? 'dark' : 'light'} />
}
