import 'server-only'

import { unstable_cache } from 'next/cache'
import { getErrorMessage } from '@/utils/error'
import { polvoClient } from './client'
import {
  ForecastParams,
  ForecastActionResponse,
  ForecastResponse,
} from './interfaces/forecast'
import { withPolvoAuth } from './withPolvoAuth'

// Server-only (called by the /api/spot-panel and /api/forecast routes), not a
// Server Action: the browser reaches it over GET, which runs in parallel and
// can be aborted.

/**
 * Cache tags on every stored forecast, so a Sargo flush can expire them
 * (POST /api/revalidate/forecast) instead of the page serving the old copy for
 * up to 15 more minutes. Tagged by spot ID and by coordinates, so an entry is
 * reachable whichever of the two the caller knows.
 */
export const FORECAST_CACHE_TAG = 'polvo-forecast'

export function forecastSpotTag(spotId: number | string): string {
  return `${FORECAST_CACHE_TAG}:spot:${spotId}`
}

/** `Number(...)` so "37.00229" and 37.00229 give the same tag. */
export function forecastCoordsTag(
  lat: number | string,
  lon: number | string
): string {
  return `${FORECAST_CACHE_TAG}:coords:${Number(lat)},${Number(lon)}`
}

function forecastTags(params: ForecastParams): string[] {
  const tags = [FORECAST_CACHE_TAG, forecastCoordsTag(params.lat, params.lon)]
  if (params.spotId !== undefined) tags.push(forecastSpotTag(params.spotId))
  return tags
}

const REVALIDATE_SECONDS = 900

// unstable_cache is stale-while-revalidate: once an entry passes `revalidate`,
// the NEXT read still gets the old copy (and kicks off a background refresh).
// For a spot nobody opened in a day that meant serving yesterday's forecast,
// starting on yesterday's date, until a reload picked up the refreshed entry.
// Past this age the cached copy is ignored and Polvo is asked directly; the
// read has already queued the background refresh, so the cache catches up.
const MAX_SERVED_AGE_MS = 2 * REVALIDATE_SECONDS * 1000

/** What's stored: the forecast plus when WE fetched it (Polvo's `_meta.cachedAt`
 * is its own cache time, which can be old in a fresh response). */
interface StoredForecast {
  forecast: ForecastResponse
  storedAt: number
}

function fetchForecast(p: ForecastParams): Promise<ForecastResponse> {
  return withPolvoAuth((token) =>
    polvoClient.getForecast(p.lat, p.lon, p, token)
  )
}

// Cached by the request params rather than by the fetch: Next keys a cached
// fetch on all its headers, and the Polvo bearer token is per server instance
// and rotates, so fetch-level caching almost never hit. A rejected call is
// never stored, so a transient failure isn't pinned for the TTL. Built per
// call because the tags depend on the spot; the cache key is the key parts
// plus the params, so entries are shared across calls as before. ("-v2": the
// stored shape gained `storedAt`; old entries are simply never read.)
async function cachedForecast(
  params: ForecastParams
): Promise<ForecastResponse> {
  const stored = await unstable_cache(
    async (p: ForecastParams): Promise<StoredForecast> => ({
      forecast: await fetchForecast(p),
      storedAt: Date.now(),
    }),
    ['polvo-forecast-v2'],
    { revalidate: REVALIDATE_SECONDS, tags: forecastTags(params) }
  )(params)

  const age = Date.now() - (stored?.storedAt ?? 0)
  if (stored?.forecast && age <= MAX_SERVED_AGE_MS) return stored.forecast
  return fetchForecast(params)
}

/** Fixed key order so equal params always produce the same cache key. */
function cacheKeyParams(params: ForecastParams): ForecastParams {
  return {
    lat: params.lat,
    lon: params.lon,
    spotId: params.spotId,
    windUnits: params.windUnits,
    swellUnits: params.swellUnits,
    tideUnits: params.tideUnits,
    tempUnits: params.tempUnits,
    surfUnits: params.surfUnits,
  }
}

export async function getForecast(
  params: ForecastParams
): Promise<ForecastActionResponse> {
  const timestamp = new Date().toISOString()

  try {
    const forecast = await cachedForecast(cacheKeyParams(params))

    return {
      data: forecast,
      error: null,
      meta: { timestamp, source: 'polvo', success: true },
    }
  } catch (error) {
    return {
      data: null,
      error: getErrorMessage(error),
      meta: { timestamp, source: 'polvo', success: false },
    }
  }
}
