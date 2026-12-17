'use client'

import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { updateMultiviews } from '@/api/sargo/actions/user'
import type { Multiview } from '@/api/sargo/interfaces/user'
import { useUser } from '@/contexts/UserContext'
import type { MultiviewMutation } from '@/lib/multiviews'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'

const NO_MULTIVIEWS: Multiview[] = []

/**
 * The user's webcam multiviews and the one way to change them. Same flow as
 * favorites: the server applies the change and its answer becomes the state.
 * Overlapping changes are safe (Server Actions run one at a time, in order).
 * `mutate` resolves to whether the change was saved.
 */
export function useMultiviews(): {
  multiviews: Multiview[]
  isSaving: boolean
  mutate: (mutation: MultiviewMutation) => Promise<boolean>
} {
  const { userData, updateSettings } = useUser()
  const [pending, setPending] = useState(0)

  const mutate = useCallback(
    async (mutation: MultiviewMutation): Promise<boolean> => {
      setPending((n) => n + 1)
      try {
        const result = await updateMultiviews(mutation)
        if (!result.success) {
          toast.error(result.error)
          return false
        }
        updateSettings({ multiviews: result.multiviews })
        return true
      } catch (error) {
        if (!recoverFromDeploySkew(error)) {
          toast.error('Failed to update multiviews')
        }
        return false
      } finally {
        setPending((n) => n - 1)
      }
    },
    [updateSettings]
  )

  return {
    multiviews: userData.settings.multiviews ?? NO_MULTIVIEWS,
    isSaving: pending > 0,
    mutate,
  }
}
