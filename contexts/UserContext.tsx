'use client'

import type { User, UserSettings } from '@/api/sargo/interfaces/user'
import { CONFIG } from '@/constants/config'
import {
  isWebKitBrowser,
  queryGeolocationPermission,
} from '@/lib/locationPermission'
import { isLocationTrackingOn, normalizeUserSettings } from '@/lib/userSettings'
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  ReactNode,
} from 'react'

type UserWithLocation = User & { latitude?: number; longitude?: number }

interface UserContextType {
  userData: UserWithLocation
  // Merge a partial update onto the current user. Always use this instead of a
  // wholesale replace so location/id/calibrationReporter survive.
  updateUser: (patch: Partial<Omit<UserWithLocation, 'settings'>>) => void
  // The same for settings: merged one by one, so overlapping changes to
  // different settings can't undo each other. Only changes what's shown; see
  // useSaveSettings, useUnitSettings, useToggleFavorite and useMultiviews.
  updateSettings: (patch: Partial<UserSettings>) => void
  requestLocation: (forceFresh?: boolean) => Promise<
    | { latitude: number; longitude: number }
    // `busy` = another request already holds the geolocation lock (contention),
    // distinct from a real failure so callers can ignore it rather than count it.
    | {
        error: 'permission' | 'unavailable' | 'timeout' | 'unsupported' | 'busy'
      }
  >
  // Drop the user's location everywhere — clears the in-memory coords and the
  // sessionStorage cache. Called when geolocation permission is denied/revoked
  // so nothing (map dot, distances) keeps showing a stale position.
  clearLocation: () => void
  // "Limp mode": location acquisition is failing (retries exhausted, or repeated
  // poll failures). The locate button goes red and polling slows but keeps
  // trying. Set from the map's retry flow and from the poll below; cleared by any
  // success.
  locationDegraded: boolean
  markLocationDegraded: (degraded: boolean) => void
  // The browser (or the OS, or an extension) refuses location to this site.
  // Set by any request that ends in PERMISSION_DENIED (background poll,
  // locate button, anything) and, outside WebKit, by the Permissions API;
  // cleared by any fix and by the Permissions API reporting it allowed again.
  // Every location UI reads this one flag (see the location research report).
  locationBlocked: boolean
}

interface StoredLocation {
  latitude: number
  longitude: number
  timestamp: number
}

const UserContext = createContext<UserContextType | undefined>(undefined)

const LOCATION_CACHE_KEY = CONFIG.api.tokens.geolocation.token
const LOCATION_CACHE_MAX_AGE = CONFIG.api.tokens.geolocation.maxAge

function getStoredLocation(): {
  latitude?: number
  longitude?: number
  timestamp?: number
} {
  if (typeof window === 'undefined') return {}

  try {
    const stored = sessionStorage.getItem(LOCATION_CACHE_KEY)
    if (stored) {
      const location = JSON.parse(stored) as StoredLocation
      if (Date.now() - location.timestamp < LOCATION_CACHE_MAX_AGE) {
        return location
      }
      sessionStorage.removeItem(LOCATION_CACHE_KEY)
    }
  } catch (error) {
    console.error('Error reading location cache:', error)
    sessionStorage.removeItem(LOCATION_CACHE_KEY)
  }

  return {}
}

function parseGeolocationError(
  error: unknown
): 'permission' | 'unavailable' | 'timeout' {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as GeolocationPositionError).code === 'number'
  ) {
    switch ((error as GeolocationPositionError).code) {
      case 1:
        return 'permission'
      case 2:
        return 'unavailable'
      case 3:
        return 'timeout'
    }
  }

  if (error instanceof Error && error.message.includes('timed out')) {
    return 'timeout'
  }

  return 'unavailable'
}

// The site's geolocation permission as the Permissions API reports it. Any
// failure (no API, query rejected) counts as not granted, so a denial is taken
// at face value.
async function isGeolocationPermissionGranted(): Promise<boolean> {
  return (await queryGeolocationPermission())?.state === 'granted'
}

export function UserProvider({
  initialUserData,
  children,
}: {
  initialUserData: User
  children: ReactNode
}) {
  const storedLocation = getStoredLocation()

  const [userData, setUserData] = useState<UserWithLocation>(() => ({
    ...initialUserData,
    latitude: storedLocation.latitude,
    longitude: storedLocation.longitude,
  }))

  const updateUser = useCallback<UserContextType['updateUser']>((patch) => {
    setUserData((prev) => ({ ...prev, ...patch }))
  }, [])

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setUserData((prev) => ({
      ...prev,
      settings: normalizeUserSettings({ ...prev.settings, ...patch }),
    }))
  }, [])

  // Synchronous in-flight guard so concurrent callers of `requestLocation`
  // observe the active request without waiting for a state flush.
  const isLocatingRef = useRef(false)
  const [lastLocationUpdate, setLastLocationUpdate] = useState<number | null>(
    storedLocation.timestamp || null
  )

  const storeLocation = useCallback((latitude: number, longitude: number) => {
    const timestamp = Date.now()
    try {
      const locationData: StoredLocation = { latitude, longitude, timestamp }
      sessionStorage.setItem(LOCATION_CACHE_KEY, JSON.stringify(locationData))
      setLastLocationUpdate(timestamp)
    } catch (error) {
      console.error('Error storing location:', error)
    }
  }, [])

  const clearLocation = useCallback(() => {
    setUserData((prev) =>
      prev.latitude == null && prev.longitude == null
        ? prev
        : { ...prev, latitude: undefined, longitude: undefined }
    )
    setLastLocationUpdate(null)
    try {
      sessionStorage.removeItem(LOCATION_CACHE_KEY)
    } catch (error) {
      console.error('Error clearing location cache:', error)
    }
  }, [])

  const [locationBlocked, setLocationBlocked] = useState(false)

  // The one place a denial is handled, whoever asked: drop the position (so no
  // stale dot, distance or drive time stays behind) and flag it for every UI.
  const handleLocationDenied = useCallback((): void => {
    setLocationBlocked(true)
    clearLocation()
  }, [clearLocation])

  const requestLocation = useCallback(
    async (forceFresh: boolean = false) => {
      // `forceFresh` skips our sessionStorage cache (the OS `maximumAge` below
      // still permits a recent fix) — used by the location poll and locate button.
      if (!forceFresh) {
        // Read the cache from sessionStorage (always fresh) rather than closed-over
        // state, which would go stale since this callback is memoized at mount.
        // getStoredLocation() already drops entries past LOCATION_CACHE_MAX_AGE.
        const cached = getStoredLocation()
        if (cached.latitude !== undefined && cached.longitude !== undefined) {
          setUserData((prev) => ({
            ...prev,
            latitude: cached.latitude,
            longitude: cached.longitude,
          }))
          setLastLocationUpdate(cached.timestamp ?? Date.now())
          return { latitude: cached.latitude, longitude: cached.longitude }
        }
      }

      if (!navigator.geolocation) {
        return { error: 'unsupported' as const }
      }

      // Synchronous guard against concurrent calls. Reported as `busy` (not a
      // failure) so a background poll colliding with a manual retry — or vice
      // versa — never counts against either one's failure budget.
      if (isLocatingRef.current) return { error: 'busy' as const }
      isLocatingRef.current = true

      const { timeouts } = CONFIG.map.location
      try {
        const position = await new Promise<GeolocationPosition>(
          (resolve, reject) => {
            const timeout = timeouts.standard
            // Set when a PERMISSION_DENIED arrived while the site permission
            // read `granted` (see below).
            let deniedWhileGranted: GeolocationPositionError | null = null
            const timeoutId = setTimeout(() => {
              reject(
                deniedWhileGranted ?? new Error('Location request timed out')
              )
            }, timeout + 2000)

            navigator.geolocation.getCurrentPosition(
              (pos) => {
                clearTimeout(timeoutId)
                resolve(pos)
              },
              (err) => {
                // Some browsers (seen in Chrome on macOS) report
                // PERMISSION_DENIED for a request and then deliver the position
                // for it anyway, while the site permission reads `granted`.
                // So when the site permission is granted, wait for a late fix
                // — but only until the timer above. The other known causes of
                // this mismatch (macOS or Windows blocking the browser, an
                // extension overriding geolocation) never deliver one, and
                // retrying them as timeouts kept the button spinning; once the
                // wait runs out the denial stands.
                if (err.code !== err.PERMISSION_DENIED) {
                  clearTimeout(timeoutId)
                  reject(err)
                  return
                }
                void isGeolocationPermissionGranted().then((granted) => {
                  if (granted) {
                    deniedWhileGranted = err
                    return
                  }
                  clearTimeout(timeoutId)
                  reject(err)
                })
              },
              {
                enableHighAccuracy: false,
                timeout,
                // `forceFresh` bypasses our sessionStorage cache (above) but still
                // lets the OS return a recent fix — much faster than a cold
                // acquisition, and it stops the locate button from timing out
                // when a usable position already exists.
                maximumAge: forceFresh
                  ? timeouts.maxAge.fresh
                  : timeouts.maxAge.standard,
              }
            )
          }
        )

        const { latitude, longitude } = position.coords

        setUserData((prev) => ({ ...prev, latitude, longitude }))
        storeLocation(latitude, longitude)
        setLocationBlocked(false)
        isLocatingRef.current = false

        return { latitude, longitude }
      } catch (error) {
        // No logging here: transient geolocation failures are expected (the OS
        // logs its own `kCLErrorLocationUnknown` anyway) and limp mode is the
        // real signal. Callers decide what a failure means.
        const kind = parseGeolocationError(error)
        isLocatingRef.current = false
        if (kind === 'permission') handleLocationDenied()
        return { error: kind }
      }
    },
    [storeLocation, handleLocationDenied]
  )

  // Clear expired location on mount. Deferred a frame so state isn't set
  // synchronously inside the effect body.
  useEffect(() => {
    if (
      !lastLocationUpdate ||
      Date.now() - lastLocationUpdate < LOCATION_CACHE_MAX_AGE
    ) {
      return
    }
    const raf = requestAnimationFrame(() => {
      setUserData((prev) => ({
        ...prev,
        latitude: undefined,
        longitude: undefined,
      }))
      setLastLocationUpdate(null)
      sessionStorage.removeItem(LOCATION_CACHE_KEY)
    })
    return (): void => cancelAnimationFrame(raf)
  }, [lastLocationUpdate])

  // Keep the location reasonably fresh without continuous `watchPosition`
  // tracking: poll a fresh fix on an interval while the tab is visible. Gated
  // on already having a fix (`hasLocationRef`) so it never triggers an
  // unsolicited permission prompt — except in limp mode, where it keeps trying
  // to recover. Pauses while the tab is hidden, fetches immediately on resume
  // (so reopening a backgrounded tab updates the dot), slows down while
  // degraded, and stops permanently if permission is revoked.
  const hasLocationRef = useRef(false)
  // Sticky: have we held a fix at any point this session? Limp-mode recovery
  // only makes sense for a fix we *lost* — a device that never located (desktop,
  // location off, VM) can't recover by retrying, so it must stay out of the poll.
  const everHadFixRef = useRef(false)
  useEffect(() => {
    const has =
      userData.latitude !== undefined && userData.longitude !== undefined
    hasLocationRef.current = has
    if (has) everHadFixRef.current = true
  }, [userData.latitude, userData.longitude])

  // Opt-out switch (Settings → Location): when off, no requests, no polling, no
  // dot — even with browser permission granted. Defaults to on.
  const locationTrackingEnabled = isLocationTrackingOn(userData.settings)

  // Outside WebKit the Permissions API is a usable hint: a block made in the
  // browser's site settings (or Chrome's auto-block) shows here before any
  // request fails. Initially only a denial is taken from it, so it can't
  // clear a denial a real request just reported; later changes count both
  // ways (unblocking in site settings clears the flag).
  useEffect(() => {
    if (!locationTrackingEnabled || isWebKitBrowser()) return
    let status: PermissionStatus | null = null
    let cancelled = false
    const handleChange = (): void => {
      if (!status) return
      if (status.state === 'denied') handleLocationDenied()
      else setLocationBlocked(false)
    }
    void queryGeolocationPermission().then((result) => {
      if (cancelled || !result) return
      status = result
      if (result.state === 'denied') handleLocationDenied()
      result.addEventListener('change', handleChange)
    })
    return (): void => {
      cancelled = true
      status?.removeEventListener('change', handleChange)
    }
  }, [locationTrackingEnabled, handleLocationDenied])

  // Limp mode: location acquisition is failing. Flipped here by repeated poll
  // failures, and by the map's retry flow via markLocationDegraded. Any success
  // (poll or manual) clears it.
  const [locationDegraded, setLocationDegraded] = useState(false)
  const pollFailuresRef = useRef(0)
  // Bounds recovery polling once degraded (reset on each entry into limp mode).
  const degradedAttemptsRef = useRef(0)
  const markLocationDegraded = useCallback((degraded: boolean): void => {
    if (degraded) degradedAttemptsRef.current = 0
    else pollFailuresRef.current = 0
    setLocationDegraded(degraded)
  }, [])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return

    // Opted out: drop any fix (removes the dot reactively) and don't track.
    // Deferred a frame so state isn't set synchronously in the effect body.
    if (!locationTrackingEnabled) {
      const raf = requestAnimationFrame(() => clearLocation())
      return (): void => cancelAnimationFrame(raf)
    }

    // The first fix on enable is driven by the map (useUserLocation), which also owns
    // the locate-button loading/error states — so we don't request here.
    const {
      pollFailureLimpThreshold,
      pollIntervalMs,
      pollIntervalDegradedMs,
      pollDegradedRecoveryAttempts,
    } = CONFIG.map.location
    let permissionDenied = false
    let intervalId: ReturnType<typeof setInterval> | null = null

    const stop = (): void => {
      if (intervalId !== null) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    const tick = async (): Promise<void> => {
      if (permissionDenied || document.hidden) return
      // Normally polling waits until we already have a fix (so it can't trigger
      // an unsolicited prompt). In limp mode we keep trying to re-acquire even
      // without one — but only to recover a fix we actually had. A device that
      // never located can't recover by retrying, so it stays gated out.
      if (
        !hasLocationRef.current &&
        (!locationDegraded || !everHadFixRef.current)
      )
        return

      const result = await requestLocation(true)
      if (!('error' in result)) {
        pollFailuresRef.current = 0
        if (locationDegraded) markLocationDegraded(false) // recovered
        return
      }
      // Contention with a manual request — not a failure; just skip this tick.
      if (result.error === 'busy') return
      if (result.error === 'permission') {
        permissionDenied = true
        stop()
        return
      }
      // Already limping: bounded recovery. After a handful of failed attempts,
      // stop the interval — stay visually degraded (button red); a manual locate
      // or a tab refocus re-arms a fresh batch.
      if (locationDegraded) {
        degradedAttemptsRef.current += 1
        if (degradedAttemptsRef.current >= pollDegradedRecoveryAttempts) stop()
        return
      }
      // Real failure (timeout / unavailable / unsupported): count toward limp.
      pollFailuresRef.current += 1
      if (pollFailuresRef.current >= pollFailureLimpThreshold) {
        markLocationDegraded(true)
      }
    }

    const start = (): void => {
      if (intervalId === null) {
        intervalId = setInterval(
          () => void tick(),
          locationDegraded ? pollIntervalDegradedMs : pollIntervalMs
        )
      }
    }

    const handleVisibility = (): void => {
      if (document.hidden) {
        stop()
      } else {
        // Re-engaging the tab grants degraded recovery a fresh batch of attempts.
        degradedAttemptsRef.current = 0
        void tick()
        start()
      }
    }

    // iOS restores backgrounded tabs from the bfcache without re-running this
    // module; `pageshow` with `persisted` is the only reliable "we're back"
    // signal there, so refresh on it too.
    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted && !document.hidden) {
        degradedAttemptsRef.current = 0
        void tick()
        start()
      }
    }

    // Refresh immediately on (re)mount so a returning user sees their current
    // position right away rather than the cached seed until the first interval.
    void tick()
    start()
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('pageshow', handlePageShow)
    return (): void => {
      stop()
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('pageshow', handlePageShow)
    }
    // Re-runs when degraded flips so the interval switches rate (and the gate
    // opens) — markLocationDegraded is stable.
  }, [
    requestLocation,
    locationTrackingEnabled,
    clearLocation,
    locationDegraded,
    markLocationDegraded,
  ])

  // Memoize so consumers don't re-render on every parent render with a
  // brand-new object identity. `setUserData` is a setState fn (stable);
  // `requestLocation` is already a stable useCallback.
  const contextValue = useMemo<UserContextType>(
    () => ({
      userData,
      updateUser,
      updateSettings,
      requestLocation,
      clearLocation,
      locationDegraded,
      markLocationDegraded,
      locationBlocked,
    }),
    [
      userData,
      updateUser,
      updateSettings,
      requestLocation,
      clearLocation,
      locationDegraded,
      markLocationDegraded,
      locationBlocked,
    ]
  )

  return (
    <UserContext.Provider value={contextValue}>{children}</UserContext.Provider>
  )
}

export function useUser() {
  const context = useContext(UserContext)
  if (!context) throw new Error('useUser must be used within UserProvider')
  return context
}
