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

// Cached by the request params rather than by the fetch: Next keys a cached
// fetch on all its headers, and the Polvo bearer token is per server instance
// and rotates, so fetch-level caching almost never hit. A rejected call is
// never stored, so a transient failure isn't pinned for the TTL. Built per
// call because the tags depend on the spot; the cache key is the key parts
// plus the params, so entries are shared across calls as before.
function cachedForecast(params: ForecastParams): Promise<ForecastResponse> {
  return unstable_cache(
    (p: ForecastParams): Promise<ForecastResponse> =>
      withPolvoAuth((token) =>
        polvoClient.getForecast(p.lat, p.lon, p, token)
      ),
    ['polvo-forecast'],
    { revalidate: 900, tags: forecastTags(params) }
  )(params)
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
