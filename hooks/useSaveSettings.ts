'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { UserSettings } from '@/api/sargo/interfaces/user'
import { useUser } from '@/contexts/UserContext'
import { saveSettings } from '@/lib/saveSettings'
import { normalizeUserSettings, pickSettings } from '@/lib/userSettings'

type SettingsKey = keyof UserSettings

/**
 * Change settings at once and save them, going back if the save fails. Only
 * the settings in the patch are ever touched, so a save can't undo a change
 * made to another setting while it was running.
 *
 * Units have their own hook (useUnitSettings), which groups quick changes.
 */
export function useSaveSettings(): {
  save: (
    patch: Partial<UserSettings>,
    messages: { success: string; error?: string }
  ) => Promise<void>
  isSaving: (key: SettingsKey) => boolean
} {
  const { userData, updateSettings } = useUser()
  const [savingKeys, setSavingKeys] = useState<readonly SettingsKey[]>([])

  // `save` can be called after an await, so it reads the settings from here
  // rather than from the render it was created in.
  const settingsRef = useRef(userData.settings)
  useEffect(() => {
    settingsRef.current = userData.settings
  }, [userData.settings])

  const save = useCallback(
    async (
      patch: Partial<UserSettings>,
      messages: { success: string; error?: string }
    ): Promise<void> => {
      const keys = Object.keys(patch) as SettingsKey[]
      const previous = pickSettings(
        normalizeUserSettings(settingsRef.current),
        keys
      )
      updateSettings(patch)
      setSavingKeys((current) => [...current, ...keys])

      const outcome = await saveSettings(patch, messages.error)

      setSavingKeys((current) => current.filter((key) => !keys.includes(key)))
      if (outcome.status === 'saved') {
        updateSettings(pickSettings(outcome.settings, keys))
        toast.success(messages.success)
      } else if (outcome.status === 'failed') {
        updateSettings(previous)
        toast.error(outcome.error)
      }
    },
    [updateSettings]
  )

  return { save, isSaving: (key) => savingKeys.includes(key) }
}
