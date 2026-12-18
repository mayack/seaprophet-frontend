import type { DirectionsApp } from '@/api/sargo/interfaces/user'
import { calculateDistance } from '@/utils/location'

export interface LatLong {
  lat: number
  long: number
}

/** A drive time is reused until the user has moved this far from where it was asked. */
export const DRIVE_TIME_REUSE_KM = 2
/** …or until it is this old. */
export const DRIVE_TIME_TTL_MS = 15 * 60 * 1000
/** A failed request (network, quota) is retried sooner than a real answer expires. */
const FAILURE_TTL_MS = 2 * 60 * 1000
/** Beyond this straight-line distance the number isn't worth a request. */
export const DRIVE_TIME_MAX_KM = 1000

interface CacheEntry {
  from: LatLong
  at: number
  /** Resolves to seconds, or null when there is no road route. */
  seconds: Promise<number | null>
  failed: boolean
}

// One entry per spot, for the whole session (the app is a single page, so
// opening the same spot again reuses it). GPS polls change the user's position
// by metres; the reuse radius keeps those from costing a Mapbox request each.
const cache = new Map<number, CacheEntry>()

/** For tests. */
export function clearDriveTimeCache(): void {
  cache.clear()
}

/**
 * Driving time in seconds from `from` to the spot, via the Mapbox Directions
 * API with the public map token. Null when there is no road route, the spot is
 * too far for the number to help, or the request failed.
 */
export function getDriveTime(
  spotId: number,
  from: LatLong,
  to: LatLong,
  now: number = Date.now()
): Promise<number | null> {
  const straightKm = calculateDistance(from.lat, from.long, to.lat, to.long)
  if (straightKm > DRIVE_TIME_MAX_KM) return Promise.resolve(null)

  const cached = cache.get(spotId)
  if (cached) {
    const movedKm = calculateDistance(
      cached.from.lat,
      cached.from.long,
      from.lat,
      from.long
    )
    const ttl = cached.failed ? FAILURE_TTL_MS : DRIVE_TIME_TTL_MS
    if (movedKm < DRIVE_TIME_REUSE_KM && now - cached.at < ttl) {
      return cached.seconds
    }
  }

  const entry: CacheEntry = {
    from,
    at: now,
    failed: false,
    seconds: Promise.resolve(null),
  }
  entry.seconds = requestDriveTime(from, to).catch(() => {
    entry.failed = true
    return null
  })
  cache.set(spotId, entry)
  return entry.seconds
}

async function requestDriveTime(
  from: LatLong,
  to: LatLong
): Promise<number | null> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
  if (!token) return null

  const coords = `${from.long},${from.lat};${to.long},${to.lat}`
  const url = new URL(
    `https://api.mapbox.com/directions/v5/mapbox/driving/${coords}`
  )
  url.searchParams.set('overview', 'false')
  url.searchParams.set('alternatives', 'false')
  url.searchParams.set('steps', 'false')
  url.searchParams.set('access_token', token)

  const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
  const data = (await res.json().catch(() => ({}))) as {
    code?: string
    routes?: Array<{ duration?: number }>
  }
  // NoRoute / NoSegment: a real answer (an island, a spot far from any road).
  if (data.code === 'NoRoute' || data.code === 'NoSegment') return null
  const duration = data.routes?.[0]?.duration
  if (!res.ok || typeof duration !== 'number') {
    throw new Error(`Directions failed: ${data.code ?? res.status}`)
  }
  return duration
}

/** "25 min", "1h 40m", "2h", "12h". */
export function formatDriveTime(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours >= 10) return `${Math.round(minutes / 60)}h`
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`
}

/**
 * Directions to the spot from wherever the user is. On iPhone and iPad the
 * user picks the app (`directionsApp` setting, Apple Maps unless set);
 * everywhere else it is Google Maps. iOS doesn't pass Apple Maps links to the
 * default navigation app, and a web page can't see which apps are installed,
 * hence the setting.
 */
export function directionsUrl(
  to: LatLong,
  appleMobile: boolean,
  app: DirectionsApp = 'apple'
): string {
  const destination = `${to.lat},${to.long}`
  if (appleMobile && app === 'google') {
    // Opens the Google Maps app; Safari shows an error if it isn't installed,
    // which the setting's description warns about.
    const url = new URL('comgooglemaps://')
    url.searchParams.set('daddr', destination)
    url.searchParams.set('directionsmode', 'driving')
    return url.toString()
  }
  if (appleMobile) {
    const url = new URL('https://maps.apple.com/directions')
    url.searchParams.set('destination', destination)
    url.searchParams.set('mode', 'driving')
    return url.toString()
  }
  const url = new URL('https://www.google.com/maps/dir/')
  url.searchParams.set('api', '1')
  url.searchParams.set('destination', destination)
  url.searchParams.set('travelmode', 'driving')
  return url.toString()
}
