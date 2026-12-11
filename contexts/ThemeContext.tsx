'use client'

import { CONFIG } from '@/constants/config'
import { ThemeProvider as NextThemesProvider } from 'next-themes'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

type ForcedTheme = 'dark' | 'light' | undefined

const ForceThemeContext = createContext<(theme: ForcedTheme) => void>(() => {})

export function ThemeProvider({ children }: { children: ReactNode }) {
  // A theme some view imposes over the user's choice (see useForcedTheme).
  const [forcedTheme, setForcedTheme] = useState<ForcedTheme>(undefined)
  return (
    <ForceThemeContext.Provider value={setForcedTheme}>
      <NextThemesProvider
        attribute="data-theme"
        defaultTheme={CONFIG.defaultTheme}
        forcedTheme={forcedTheme}
        enableSystem
        enableColorScheme
        value={{
          dark: 'dark',
          light: 'light',
          system: 'system',
        }}
        storageKey="theme"
      >
        {children}
      </NextThemesProvider>
    </ForceThemeContext.Provider>
  )
}

/**
 * Show the whole app in `theme` while the caller is mounted and passes it
 * (e.g. dark while the wind layer is on), leaving the user's own choice
 * untouched; undefined, or unmounting, gives it back. Read the theme in
 * effect as `forcedTheme ?? resolvedTheme` from next-themes' useTheme:
 * resolvedTheme alone ignores the forced one.
 */
export function useForcedTheme(theme: ForcedTheme): void {
  const setForcedTheme = useContext(ForceThemeContext)
  useEffect(() => {
    setForcedTheme(theme)
    return () => setForcedTheme(undefined)
  }, [theme, setForcedTheme])
}
