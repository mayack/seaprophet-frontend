import { describe, expect, it } from 'vitest'
import type { UserSettings } from '@/api/sargo/interfaces/user'
import { DEFAULT_UNITS } from '@/constants/units'
import {
  hasDevModeAccess,
  isDevModeActive,
  normalizeUserSettings,
} from '@/lib/userSettings'
import { ANSWERED } from './locationConsentFixture'

describe('normalizeUserSettings', () => {
  it.each([undefined, null, {}])('fills every default for %o', (settings) => {
    expect(normalizeUserSettings(settings)).toMatchObject({
      units: DEFAULT_UNITS,
      favorites: [],
      multiviews: [],
      camObserverEnabled: true,
      // Not asked yet, so off (see the location consent tests below).
      locationTrackingEnabled: false,
      mapStyleMode: 'satellite',
    })
  })

  it('keeps location tracking off until the location dialog is answered', () => {
    expect(normalizeUserSettings({}).locationTrackingEnabled).toBe(false)
    // An answer to an older wording counts as not asked.
    expect(
      normalizeUserSettings({
        locationConsent: { ...ANSWERED.locationConsent, version: 0 },
      }).locationTrackingEnabled
    ).toBe(false)
    expect(normalizeUserSettings(ANSWERED).locationTrackingEnabled).toBe(true)
    expect(
      normalizeUserSettings({ ...ANSWERED, locationTrackingEnabled: false })
        .locationTrackingEnabled
    ).toBe(false)
  })

  it('keeps what the user picked', () => {
    const picked: UserSettings = {
      units: {
        wind_speed: 'mps',
        surf_height: 'meters',
        swell_height: 'meters',
        tide_height: 'meters',
        temperature: 'fahrenheit',
      },
      theme: 'dark',
      favorites: [3, 1],
      multiviews: [{ id: 'a1', name: 'Home', spotIds: [4, 2] }],
      camObserverEnabled: false,
      locationTrackingEnabled: false,
      homeSpot: { latitude: 39.35, longitude: -9.38, name: 'Peniche' },
      mapStyleMode: 'default',
    }
    expect(normalizeUserSettings(picked)).toEqual(picked)
  })

  it('fills only the units that are missing', () => {
    const partial = {
      units: { wind_speed: 'kph' },
    } as Partial<UserSettings>
    expect(normalizeUserSettings(partial).units).toEqual({
      ...DEFAULT_UNITS,
      wind_speed: 'kph',
    })
  })

  it('replaces favorites that are not a list', () => {
    const broken = { favorites: 'nope' } as unknown as Partial<UserSettings>
    expect(normalizeUserSettings(broken).favorites).toEqual([])
  })

  it('gives the same result when run twice', () => {
    const once = normalizeUserSettings({ favorites: [5] })
    expect(normalizeUserSettings(once)).toEqual(once)
  })
})

describe('dev mode', () => {
  it('needs access granted on the user', () => {
    expect(hasDevModeAccess({ calibrationReporter: true })).toBe(true)
    expect(hasDevModeAccess({ calibrationReporter: false })).toBe(false)
    expect(hasDevModeAccess({})).toBe(false)
  })

  it('is active only with access and the setting on', () => {
    const on = { camObserverEnabled: true }
    const off = { camObserverEnabled: false }
    expect(isDevModeActive({ calibrationReporter: true, settings: on })).toBe(
      true
    )
    expect(isDevModeActive({ calibrationReporter: true, settings: off })).toBe(
      false
    )
    expect(isDevModeActive({ calibrationReporter: false, settings: on })).toBe(
      false
    )
  })
})
