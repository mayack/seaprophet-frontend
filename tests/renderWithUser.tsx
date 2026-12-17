import { renderHook, type RenderHookResult } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { UserSettings } from '@/api/sargo/interfaces/user'
import { UserProvider, useUser } from '@/contexts/UserContext'
import {
  normalizeUserSettings,
  type NormalizedUserSettings,
} from '@/lib/userSettings'

/** Run a hook inside the app's real user context, next to what it shows. */
export function renderWithUser<T>(
  settings: Partial<UserSettings>,
  useHook: () => T
): RenderHookResult<{ hook: T; shown: NormalizedUserSettings }, unknown> {
  const initialUserData = {
    username: 'ana',
    email: '',
    settings: normalizeUserSettings(settings),
  }
  return renderHook(
    () => ({
      hook: useHook(),
      shown: normalizeUserSettings(useUser().userData.settings),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <UserProvider initialUserData={initialUserData}>
          {children}
        </UserProvider>
      ),
    }
  )
}
