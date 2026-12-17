'use client'

import { useCallback, useState } from 'react'
import { Heart, HeartCrack } from 'lucide-react'
import { toast } from 'sonner'
import { toggleFavorite } from '@/api/sargo/actions/user'
import { useUser } from '@/contexts/UserContext'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'

const ERROR_MESSAGE = 'Failed to update favorites'

/**
 * Add a spot to the user's favorites, or remove it. The server applies the
 * change and its answer becomes the state. One at a time: `togglingId` is the
 * spot being changed.
 */
export function useToggleFavorite(): {
  toggle: (spot: { id: number; name: string }) => Promise<void>
  togglingId: number | null
} {
  const { updateSettings } = useUser()
  const [togglingId, setTogglingId] = useState<number | null>(null)

  const toggle = useCallback(
    async ({ id, name }: { id: number; name: string }): Promise<void> => {
      if (togglingId !== null) return
      setTogglingId(id)
      try {
        const result = await toggleFavorite(id)
        if (!result.success) {
          toast.error(result.error || ERROR_MESSAGE)
          return
        }
        updateSettings({ favorites: result.favorites })
        const Icon = result.isFavorite ? Heart : HeartCrack
        toast.success(
          `${name} ${result.isFavorite ? 'added to' : 'removed from'} favorites`,
          { icon: <Icon className="size-4" /> }
        )
      } catch (error) {
        if (!recoverFromDeploySkew(error)) toast.error(ERROR_MESSAGE)
      } finally {
        setTogglingId(null)
      }
    },
    [togglingId, updateSettings]
  )

  return { toggle, togglingId }
}
