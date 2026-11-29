import { timingSafeEqual } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { revalidateTag } from 'next/cache'
import {
  FORECAST_CACHE_TAG,
  forecastCoordsTag,
  forecastSpotTag,
} from '@/api/polvo/forecast'

/**
 * POST /api/revalidate/forecast — expire the site's cached Polvo forecasts.
 *
 * Called by Sargo right after it flushes Polvo's cache. Without it the site
 * kept its own copy for up to 15 minutes, and then served it once more while
 * fetching the new one, so a flushed spot still showed the old forecast.
 *
 * Body: { spotId?, lat?, lng? } for one spot, or { all: true } for everything.
 * Auth: `X-Service-API-Key` must equal POLVO_SERVICE_API_KEY, the key Sargo
 * already sends to Polvo. `/api/*` skips the edge proxy, so this check is the
 * only gate.
 */
export const dynamic = 'force-dynamic'

function isAuthorized(request: NextRequest): boolean {
  const expected = process.env.POLVO_SERVICE_API_KEY
  const given = request.headers.get('x-service-api-key')
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function isCoord(value: unknown): value is number | string {
  return (
    (typeof value === 'number' || typeof value === 'string') &&
    value !== '' &&
    Number.isFinite(Number(value))
  )
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!isAuthorized(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    all?: unknown
    spotId?: unknown
    lat?: unknown
    lng?: unknown
  } | null

  const tags: string[] = []
  if (body?.all === true) {
    tags.push(FORECAST_CACHE_TAG)
  } else {
    if (typeof body?.spotId === 'number' || typeof body?.spotId === 'string') {
      const id = String(body.spotId).trim()
      if (/^\d+$/.test(id)) tags.push(forecastSpotTag(id))
    }
    if (isCoord(body?.lat) && isCoord(body?.lng)) {
      tags.push(forecastCoordsTag(body.lat, body.lng))
    }
  }

  if (tags.length === 0) {
    return Response.json(
      { error: 'Give { all: true }, a spotId, or lat and lng' },
      { status: 400 }
    )
  }

  // `{ expire: 0 }`, not 'max': the next view must fetch the new forecast,
  // not get the old one once more while it refreshes in the background.
  for (const tag of tags) revalidateTag(tag, { expire: 0 })

  return Response.json(
    { revalidated: true, tags },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
