'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useUser } from '@/contexts/UserContext'
import { getDriveTime, type LatLong } from '@/lib/driveTime'

/**
 * Seconds to drive from the user's position to the spot, or null while unknown
 * (no location yet, no road route, request failed). Repeat calls for the same
 * spot are served from `getDriveTime`'s cache, so GPS polls cost nothing.
 */
export function useDriveTime(
  spotId: number | undefined,
  to: LatLong | undefined
): number | null {
  const { userData } = useUser()
  const { latitude, longitude } = userData
  const toLat = to?.lat
  const toLong = to?.long

  const [result, setResult] = useState<{
    key: string
    seconds: number | null
  } | null>(null)
  const key = `${spotId}:${toLat},${toLong}`

  useEffect(() => {
    if (
      spotId === undefined ||
      toLat === undefined ||
      toLong === undefined ||
      latitude === undefined ||
      longitude === undefined
    ) {
      return
    }
    let cancelled = false
    void getDriveTime(
      spotId,
      { lat: latitude, long: longitude },
      { lat: toLat, long: toLong }
    ).then((seconds) => {
      if (!cancelled) setResult({ key, seconds })
    })
    return () => {
      cancelled = true
    }
  }, [spotId, toLat, toLong, latitude, longitude, key])

  const hasOrigin = latitude !== undefined && longitude !== undefined
  return hasOrigin && result?.key === key ? result.seconds : null
}

function noopSubscribe(): () => void {
  return () => {}
}

/** iPhone, iPad or iPod touch (iPadOS reports itself as a Mac with touch). */
function isAppleMobile(): boolean {
  const ua = navigator.userAgent
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  )
}

/** iPhone or iPad, where the user picks the directions app. False on the server. */
export function useIsAppleMobile(): boolean {
  return useSyncExternalStore(noopSubscribe, isAppleMobile, () => false)
}
