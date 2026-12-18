'use client'

import { useEffect, useRef, type RefObject } from 'react'
import { isWebKitBrowser } from './utils'

/**
 * Live-detect geolocation permission changes via the Permissions API.
 *
 * Skips WebKit/iOS — its Permissions API geolocation state is unreliable and
 * would flip the button to blocked even when location actually works. There we
 * rely on getCurrentPosition results (useUserLocation's requests) instead.
 *
 * Returns the latest permission in a ref, null while unknown.
 */
export function useLocationPermission({
  enabled,
  onDenied,
  onGranted,
}: {
  enabled: boolean
  /** Already denied, or revoked just now. */
  onDenied: () => void
  /** Granted just now: not called when it already was. */
  onGranted: () => void
}): RefObject<PermissionState | null> {
  const permissionRef = useRef<PermissionState | null>(null)

  useEffect(() => {
    if (!enabled || isWebKitBrowser() || !navigator.permissions?.query) return

    let status: PermissionStatus | null = null
    let cancelled = false

    const handleChange = (): void => {
      if (!status) return
      const previous = permissionRef.current
      permissionRef.current = status.state
      if (status.state === 'denied') onDenied()
      else if (status.state === 'granted' && previous !== 'granted') onGranted()
    }

    navigator.permissions
      .query({ name: 'geolocation' })
      .then((result) => {
        if (cancelled) return
        status = result
        permissionRef.current = result.state
        if (result.state === 'denied') onDenied()
        result.addEventListener('change', handleChange)
      })
      .catch(() => {})

    return (): void => {
      cancelled = true
      status?.removeEventListener('change', handleChange)
    }
  }, [enabled, onDenied, onGranted])

  return permissionRef
}
