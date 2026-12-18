import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DRIVE_TIME_TTL_MS,
  clearDriveTimeCache,
  directionsUrl,
  formatDriveTime,
  getDriveTime,
} from '@/lib/driveTime'

const lisbon = { lat: 38.7223, long: -9.1393 }
// ~300 m from Lisbon: a GPS poll's worth of movement.
const lisbonNudged = { lat: 38.725, long: -9.1393 }
const cascais = { lat: 38.6979, long: -9.4215 }
const guincho = { lat: 38.7316, long: -9.4727 }
const honolulu = { lat: 21.3069, long: -157.8583 }

const respond = (body: unknown, ok = true) =>
  ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response

describe('getDriveTime', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN', 'pk.test')
    vi.stubGlobal('fetch', fetchMock)
    clearDriveTimeCache()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('asks Mapbox for a driving route and returns its duration', async () => {
    fetchMock.mockResolvedValueOnce(
      respond({ code: 'Ok', routes: [{ duration: 1500 }] })
    )
    await expect(getDriveTime(1, lisbon, guincho)).resolves.toBe(1500)
    const url = String(fetchMock.mock.calls[0][0])
    expect(url).toContain(
      '/directions/v5/mapbox/driving/-9.1393,38.7223;-9.4727,38.7316'
    )
    expect(url).toContain('access_token=pk.test')
  })

  it('reuses the answer while the user stays within the reuse radius', async () => {
    fetchMock.mockResolvedValue(
      respond({ code: 'Ok', routes: [{ duration: 1500 }] })
    )
    await getDriveTime(1, lisbon, guincho, 0)
    await expect(getDriveTime(1, lisbonNudged, guincho, 60_000)).resolves.toBe(
      1500
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('asks again once the user has moved or the answer is old', async () => {
    fetchMock.mockResolvedValue(
      respond({ code: 'Ok', routes: [{ duration: 1500 }] })
    )
    await getDriveTime(1, lisbon, guincho, 0)
    await getDriveTime(1, cascais, guincho, 1000)
    await getDriveTime(1, cascais, guincho, 1000 + DRIVE_TIME_TTL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('shares one request between callers for the same spot', async () => {
    fetchMock.mockResolvedValue(
      respond({ code: 'Ok', routes: [{ duration: 1500 }] })
    )
    await Promise.all([
      getDriveTime(1, lisbon, guincho, 0),
      getDriveTime(1, lisbon, guincho, 0),
    ])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns null when there is no road route', async () => {
    fetchMock.mockResolvedValueOnce(respond({ code: 'NoRoute', routes: [] }))
    await expect(getDriveTime(1, lisbon, guincho)).resolves.toBeNull()
  })

  it('returns null on a failed request and retries it sooner', async () => {
    fetchMock.mockResolvedValueOnce(respond({ message: 'Nope' }, false))
    await expect(getDriveTime(1, lisbon, guincho, 0)).resolves.toBeNull()
    fetchMock.mockResolvedValueOnce(
      respond({ code: 'Ok', routes: [{ duration: 1500 }] })
    )
    await expect(getDriveTime(1, lisbon, guincho, 3 * 60_000)).resolves.toBe(
      1500
    )
  })

  it('makes no request for a spot an ocean away', async () => {
    await expect(getDriveTime(1, lisbon, honolulu)).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('formatDriveTime', () => {
  it.each([
    [20, '1 min'],
    [25 * 60, '25 min'],
    [125 * 60, '2h 5m'],
    [100 * 60, '1h 40m'],
    [120 * 60, '2h'],
    [12.4 * 3600, '12h'],
  ])('%s s → %s', (seconds, label) => {
    expect(formatDriveTime(seconds)).toBe(label)
  })
})

describe('directionsUrl', () => {
  it('opens Google Maps directions to the spot, from the current location', () => {
    const url = new URL(directionsUrl(guincho, false))
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/')
    expect(url.searchParams.get('destination')).toBe('38.7316,-9.4727')
    expect(url.searchParams.get('travelmode')).toBe('driving')
    expect(url.searchParams.has('origin')).toBe(false)
  })

  it('uses the unified Apple Maps link on iOS by default', () => {
    const url = new URL(directionsUrl(guincho, true))
    expect(url.origin + url.pathname).toBe('https://maps.apple.com/directions')
    expect(url.searchParams.get('destination')).toBe('38.7316,-9.4727')
    expect(url.searchParams.get('mode')).toBe('driving')
    expect(directionsUrl(guincho, true, 'apple')).toBe(url.toString())
  })

  it('opens the Google Maps app on iOS when the user picked it', () => {
    const url = new URL(directionsUrl(guincho, true, 'google'))
    expect(url.protocol).toBe('comgooglemaps:')
    expect(url.searchParams.get('daddr')).toBe('38.7316,-9.4727')
    expect(url.searchParams.get('directionsmode')).toBe('driving')
  })

  it('ignores the choice off iOS, where it is always Google Maps', () => {
    expect(directionsUrl(guincho, false, 'apple')).toBe(
      directionsUrl(guincho, false)
    )
  })
})
