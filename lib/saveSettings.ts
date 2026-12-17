import { updateUserSettings } from '@/api/sargo/actions/user'
import type { UserSettings } from '@/api/sargo/interfaces/user'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'
import type { NormalizedUserSettings } from '@/lib/userSettings'

export type SaveOutcome =
  | { status: 'saved'; settings: NormalizedUserSettings }
  | { status: 'failed'; error: string }
  /** The page is reloading into a new build; leave everything as it is. */
  | { status: 'reloading' }

/** Save the settings in `patch`, leaving the rest alone. Never throws. */
export async function saveSettings(
  patch: Partial<UserSettings>,
  fallbackError = 'Settings could not be saved'
): Promise<SaveOutcome> {
  try {
    const result = await updateUserSettings(patch)
    return result.success
      ? { status: 'saved', settings: result.settings }
      : { status: 'failed', error: result.error || fallbackError }
  } catch (error) {
    if (recoverFromDeploySkew(error)) return { status: 'reloading' }
    return {
      status: 'failed',
      error: error instanceof Error ? error.message : fallbackError,
    }
  }
}
