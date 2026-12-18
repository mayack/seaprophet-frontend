'use client'

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type mapboxgl from 'mapbox-gl'
import { CONFIG } from '@/constants/config'
import { useUser } from '@/contexts/UserContext'
import type { Coordinates, LocationState } from '@/types/map'
import { useLocationPermission } from './useLocationPermission'
import type { MapInstance } from './useMapInstance'
import { useUserLocationDot } from './useUserLocationDot'
import { isUserCloseToLocation } from './utils'

const { maxRetries, retryDelays } = CONFIG.map.location

/** How soon to try again while another request is using geolocation. */
const BUSY_RETRY_MS = 1000

/** Lets a just-loaded map (and the permission lookup) settle before locating. */
const LOAD_SETTLE_MS = 100

interface UseUserLocationOptions {
  /** Settings → Location. Off: no dot, and nothing is requested. */
  enabled: boolean
  /** Don't fly to the user when the map loads. */
  skipInitialFlyTo: boolean
  /** Don't ask for the user's location when the map loads (direct links). */
  skipAutoRequest: boolean
}

interface UseUserLocationReturn {
  locationState: LocationState
  retryCount: number
  requestUserLocation: (recenter?: boolean) => Promise<void>
  recenterToUser: () => void
  /** Put the dot back after a style switch wiped it. */
  restoreDot: (map: mapboxgl.Map) => void
}

/**
 * The user on the map: their dot, the camera following it, and the locate
 * button's state. The fixes themselves come from UserContext, which also polls.
 */
export function useUserLocation(
  instance: MapInstance,
  { enabled, skipInitialFlyTo, skipAutoRequest }: UseUserLocationOptions
): UseUserLocationReturn {
  const { map, mapRef, cameraRef, isLoaded, beforeRemove } = instance
  const {
    userData: { latitude, longitude },
    requestLocation,
    clearLocation,
    locationDegraded,
    markLocationDegraded,
    locationBlocked,
  } = useUser()
  const { dotRef, placeDot, removeDot, restoreDot } =
    useUserLocationDot(instance)

  const [locationState, setLocationState] = useState<LocationState>('idle')
  const [retryCount, setRetryCount] = useState(0)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>(null)

  // For effects and listeners that check the state without reacting to it.
  const locationStateRef = useRef(locationState)
  useEffect(() => {
    locationStateRef.current = locationState
  }, [locationState])

  // Single source of truth for the locate button once located: where the map
  // actually is relative to the dot. Without a dot there's no centered /
  // off-center yet (idle, locating, denied), so leave those states alone — the
  // button is then never blue while recenterToUser is a no-op.
  const syncStateToMapCenter = useCallback((): void => {
    const map = mapRef.current
    const dot = dotRef.current
    if (!map || !dot) return

    const { lat, lng } = dot.getLngLat()
    const center = map.getCenter()
    setLocationState(
      isUserCloseToLocation(lat, lng, center.lat, center.lng)
        ? 'centered'
        : 'off-center'
    )
  }, [mapRef, dotRef])

  // Re-read on *every* settle, so it's immune to ordering: an intermediate one
  // (e.g. one camera animation interrupting another) may briefly read
  // off-center, but the final settle always lands on the truth.
  useEffect(() => {
    if (!map) return
    map.on('moveend', syncStateToMapCenter)
    return (): void => {
      map.off('moveend', syncStateToMapCenter)
    }
  }, [map, syncStateToMapCenter])

  // A fix landed: fly there if a recenter was armed and the user hasn't taken
  // the camera over since. Otherwise just reflect where the map is.
  const resolveRecenter = useCallback(
    (coords: Coordinates): void => {
      if (cameraRef.current?.resolveRecenter(coords) === 'flew') {
        setLocationState('centered')
      } else {
        syncStateToMapCenter()
      }
    },
    [cameraRef, syncStateToMapCenter]
  )

  // Single reconcile for the dot, driven by the latest fix (see UserContext).
  // One effect owns the whole lifecycle so create / update / remove can't get
  // split across effects or race each other:
  //   • tracking off or no coords (never located, or permission denied/cleared)
  //     → no dot, so a stale one can never linger;
  //   • first fix → create the dot and settle the camera and button (we may be
  //     far from the user, e.g. a remembered view);
  //   • later fixes (polls) → move the dot, and while centered (e.g. driving)
  //     follow with the camera — but only past the GPS-jitter threshold so a
  //     stationary dot doesn't make the map twitch each poll. Panning away
  //     flips the state to off-center, which stops the following (Google Maps
  //     model), and so does a focused card.
  useEffect(() => {
    const map = mapRef.current
    if (!isLoaded || !map) return

    if (!enabled || latitude == null || longitude == null) {
      removeDot()
      return
    }

    const coords: Coordinates = [longitude, latitude]
    const isFirstFix = !dotRef.current
    placeDot({ latitude, longitude })
    if (isFirstFix) {
      resolveRecenter(coords)
      return
    }

    const camera = cameraRef.current
    if (!camera || camera.hasSpotFocus) return
    if (locationStateRef.current !== 'centered') return
    const center = map.getCenter()
    if (isUserCloseToLocation(latitude, longitude, center.lat, center.lng)) {
      return
    }
    camera.followUser(coords)
  }, [
    latitude,
    longitude,
    isLoaded,
    enabled,
    mapRef,
    cameraRef,
    dotRef,
    placeDot,
    removeDot,
    resolveRecenter,
  ])

  const requestUserLocation = useCallback(
    async (recenter = true): Promise<void> => {
      const giveUp = (state: LocationState): void => {
        setRetryCount(0)
        cameraRef.current?.cancelRecenter()
        setLocationState(state)
      }

      const attempt = async (retries: number): Promise<void> => {
        if (!mapRef.current) return
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null

        setLocationState('loading')
        // Arm the recenter against the current camera epoch (idempotent across
        // the retries below). If the user pans/zooms/opens a card before the fix
        // lands, the controller drops the fly when we resolve.
        if (recenter) cameraRef.current?.beginRecenter()
        // Force a fresh fix so tapping locate truly re-locates (not a cached point).
        const result = await requestLocation(true)

        if (!('error' in result)) {
          setRetryCount(0)
          markLocationDegraded(false)
          placeDot(result)
          // Deep-linked to a spot: show the dot + a live (off-center) locate
          // button, but keep the camera on the spot rather than flying.
          if (recenter) resolveRecenter([result.longitude, result.latitude])
          else syncStateToMapCenter()
          return
        }

        switch (result.error) {
          case 'busy':
            // A background poll holds the geolocation lock. Not a failure —
            // don't touch the retry budget; just try again shortly (stay in
            // loading) once it releases.
            retryTimerRef.current = setTimeout(
              () => void attempt(retries),
              BUSY_RETRY_MS
            )
            return
          case 'permission':
            // Clear any stale coords so the existing dot is removed (a denied
            // retry from the button must not leave the old dot on the map).
            clearLocation()
            giveUp('permission-denied')
            return
          case 'unavailable':
          case 'timeout':
            if (retries < maxRetries) {
              setRetryCount(retries + 1)
              retryTimerRef.current = setTimeout(
                () => void attempt(retries + 1),
                retryDelays[retries] ?? retryDelays[retryDelays.length - 1]
              )
              return
            }
        }
        // Retries exhausted, or no geolocation at all → limp mode. The button
        // goes red (error), and polling slows but keeps trying to recover.
        giveUp('error')
        markLocationDegraded(true)
      }

      await attempt(0)
    },
    [
      mapRef,
      cameraRef,
      requestLocation,
      clearLocation,
      markLocationDegraded,
      placeDot,
      resolveRecenter,
      syncStateToMapCenter,
    ]
  )

  const permissionRef = useLocationPermission({
    enabled,
    // Clear coords + cache at the source so nothing re-seeds a stale dot on
    // refresh.
    onDenied: useCallback((): void => {
      clearLocation()
      removeDot()
      setLocationState('permission-denied')
    }, [clearLocation, removeDot]),
    // Recover on prompt→granted as well as denied→granted. If the user takes
    // long enough to allow that our initial request already timed out and the
    // button went red, nothing else would re-locate. Skip when a request is
    // already in flight (loading) or we're already located, so the normal
    // quick-grant path doesn't fire a duplicate request.
    onGranted: useCallback((): void => {
      const state = locationStateRef.current
      if (
        state === 'idle' ||
        state === 'error' ||
        state === 'permission-denied'
      ) {
        void requestUserLocation()
      }
    }, [requestUserLocation]),
  })

  // First load: locate the user once the map has settled. Reads the settings
  // as they are by then, so turning location on or off while the map is still
  // loading counts.
  const locateOnLoad = useEffectEvent((): void => {
    // Off, or already asked for (the setting was just turned on, which asks).
    if (!enabled || locationStateRef.current === 'loading') return
    // Don't seed the dot from the cached location if permission was revoked —
    // otherwise a refresh shows a stale dot until the user interacts. (The
    // permission lookup is async; it's almost always settled by now.)
    if (permissionRef.current === 'denied') {
      setLocationState('permission-denied')
      return
    }
    if (latitude && longitude) {
      // Cached fix: the reconcile effect has already created the dot (it runs
      // the moment `isLoaded` flips). Here we only arm the recenter — unless
      // the map started at a remembered/deep-linked position — and let the
      // controller decide whether to fly (it skips when we're already at the
      // user, or the user grabbed the camera in the meantime).
      if (!skipInitialFlyTo) cameraRef.current?.beginRecenter()
      resolveRecenter([longitude, latitude])
      return
    }
    // No cached location. Re-determine it so the dot + locate button work —
    // but only when it won't trigger an unsolicited prompt: either permission
    // is already granted (a returning user whose 5-min cache expired, e.g. the
    // tab was discarded and reloaded as a deep link) or it's a normal,
    // non-deep-link load. Recenter only when it's not a deep link.
    if (permissionRef.current === 'granted' || !skipAutoRequest) {
      void requestUserLocation(!skipAutoRequest)
    }
  })

  useLayoutEffect(() => {
    if (!map) return

    let timer: ReturnType<typeof setTimeout> | null = null
    const handleLoad = (): void => {
      timer = setTimeout(() => locateOnLoad(), LOAD_SETTLE_MS)
    }
    map.on('load', handleLoad)

    return (): void => {
      map.off('load', handleLoad)
      if (timer) clearTimeout(timer)
    }
  }, [map])

  const recenterToUser = useCallback((): void => {
    const dot = dotRef.current
    if (!dot) return
    const { lng, lat } = dot.getLngLat()
    // Explicit user recenter — always flies, and resumes follow (centered).
    cameraRef.current?.recenterNow([lng, lat])
    setLocationState('centered')
  }, [cameraRef, dotRef])

  // React to the Settings → Location toggle (or the map's enable dialog). Only
  // fires on a real flip, not the initial mount (the first load owns that).
  const wasEnabledRef = useRef(enabled)
  useEffect(() => {
    const wasEnabled = wasEnabledRef.current
    wasEnabledRef.current = enabled
    if (!isLoaded) return

    if (wasEnabled && !enabled) {
      // Turned off: clear any located state + limp so a later re-enable shows
      // a fresh "locating…" spinner instead of a stale blue/red button.
      setLocationState('idle')
      markLocationDegraded(false)
    } else if (!wasEnabled && enabled) {
      // Turned on: locate + recenter, which respects a takeover if the user
      // grabs the map while the fix is in flight.
      void requestUserLocation()
    }
  }, [enabled, isLoaded, requestUserLocation, markLocationDegraded])

  // A denial from anywhere (UserContext's background poll included, the
  // Safari case where the button used to stay blue): UserContext has already
  // dropped the coords, which removes the dot; here the button follows. Once
  // something clears the block, drop back to idle so a click locates again.
  // Adjusted while rendering (React's pattern for state that follows a prop),
  // so the button never shows a frame of the old state.
  const [seenBlocked, setSeenBlocked] = useState(locationBlocked)
  if (seenBlocked !== locationBlocked) {
    setSeenBlocked(locationBlocked)
    if (locationBlocked) {
      setLocationState('permission-denied')
      setRetryCount(0)
    } else if (locationState === 'permission-denied') {
      setLocationState('idle')
    }
  }
  // …and anything in flight for the old state stops.
  useEffect(() => {
    if (!locationBlocked) return
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = null
    cameraRef.current?.cancelRecenter()
  }, [locationBlocked, cameraRef])

  // Reflect limp mode in the locate button by folding it into locationState =
  // 'error' (so the button rendering needs no extra cases — red + retry). We
  // never override an in-flight request (loading) or a hard permission denial.
  useEffect(() => {
    const state = locationStateRef.current
    if (locationDegraded) {
      if (state !== 'loading' && state !== 'permission-denied') {
        setLocationState('error')
      }
    } else if (state === 'error') {
      // Recovered elsewhere (e.g. a background poll succeeded) → re-derive the
      // button state from the dot's position.
      syncStateToMapCenter()
    }
  }, [locationDegraded, syncStateToMapCenter])

  useLayoutEffect(
    () =>
      beforeRemove(() => {
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
        setRetryCount(0)
      }),
    [beforeRemove]
  )

  return {
    locationState,
    retryCount,
    requestUserLocation,
    recenterToUser,
    restoreDot,
  }
}
