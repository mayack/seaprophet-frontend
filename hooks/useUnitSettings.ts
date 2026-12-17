'use client'

import { useCallback, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { normalizeUserUnits, type UserUnits } from '@/constants/units'
import { useUser } from '@/contexts/UserContext'
import { saveSettings } from '@/lib/saveSettings'

const UNITS_TOAST_ID = 'units-updated'
const SAVE_DELAY_MS = 1000

function unitsEqual(a: UserUnits, b: UserUnits): boolean {
  return (Object.keys(a) as (keyof UserUnits)[]).every(
    (key) => a[key] === b[key]
  )
}

/**
 * The user's units, and changing them. A change shows at once and is saved a
 * second later, so a few quick ones are saved together. One save runs at a
 * time; if it fails, the units go back to the last saved ones.
 */
export function useUnitSettings(): {
  units: UserUnits
  changeUnit: (unit: keyof UserUnits, value: string) => void
} {
  const { userData, updateSettings } = useUser()
  const units = normalizeUserUnits(userData.settings.units)

  // What's shown, and what the server last confirmed. Seeded once and never
  // synced from `units`: those already include the unsaved change, so the two
  // would look equal and the change would never be saved.
  const shownRef = useRef(units)
  const savedRef = useRef(units)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSavingRef = useRef(false)

  const show = useCallback(
    (next: UserUnits): void => {
      shownRef.current = next
      updateSettings({ units: next })
    },
    [updateSettings]
  )

  const flush = useCallback(async (): Promise<void> => {
    // The running save picks up newer changes itself when it finishes.
    if (isSavingRef.current) return
    isSavingRef.current = true

    while (!unitsEqual(shownRef.current, savedRef.current)) {
      const sent = shownRef.current
      const outcome = await saveSettings({ units: sent })
      if (outcome.status === 'reloading') break
      if (outcome.status === 'saved') savedRef.current = outcome.settings.units

      // Changed again meanwhile: go round and save that instead.
      if (shownRef.current !== sent) continue
      show(savedRef.current)
      if (outcome.status === 'saved') {
        toast.success('Units updated', { id: UNITS_TOAST_ID })
      } else {
        toast.error(outcome.error)
      }
    }

    isSavingRef.current = false
  }, [show])

  const changeUnit = useCallback(
    (unit: keyof UserUnits, value: string): void => {
      show({ ...shownRef.current, [unit]: value })
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        void flush()
      }, SAVE_DELAY_MS)
    },
    [show, flush]
  )

  // Closing the settings saves a waiting change right away.
  useEffect(() => {
    return (): void => {
      if (!timerRef.current) return
      clearTimeout(timerRef.current)
      timerRef.current = null
      void flush()
    }
  }, [flush])

  return { units, changeUnit }
}
