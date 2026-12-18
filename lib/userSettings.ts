import type { LocationConsent, UserSettings } from '@/api/sargo/interfaces/user'
import { CONFIG } from '@/constants/config'
import { normalizeUserUnits } from '@/constants/units'
import { normalizeMultiviews } from '@/lib/multiviews'

export type NormalizedUserSettings = Omit<
  UserSettings,
  | 'multiviews'
  | 'camObserverEnabled'
  | 'locationTrackingEnabled'
  | 'mapStyleMode'
> & {
  multiviews: NonNullable<UserSettings['multiviews']>
  camObserverEnabled: boolean
  locationTrackingEnabled: boolean
  mapStyleMode: NonNullable<UserSettings['mapStyleMode']>
}

/**
 * Bump when what the location dialog says changes in a way users should see
 * (a new use of their location, a new party it goes to): everyone who answered
 * an older version is asked again, and tracking waits until they answer.
 */
export const LOCATION_CONSENT_VERSION = 1

/** Whether the user has answered the current location dialog, either way. */
export function hasAnsweredLocationConsent(
  settings?: Partial<UserSettings> | null
): boolean {
  return (settings?.locationConsent?.version ?? 0) >= LOCATION_CONSENT_VERSION
}

/** The record to save for an answer given now. */
export function locationConsentAnswer(
  choice: LocationConsent['choice']
): LocationConsent {
  return {
    choice,
    version: LOCATION_CONSENT_VERSION,
    at: new Date().toISOString(),
  }
}

/**
 * Location tracking is on when the user hasn't turned it off (it's opt-out)
 * and has answered the location dialog. Before they answer nothing asks for
 * their location, so the browser's prompt never comes before ours.
 */
export function isLocationTrackingOn(
  settings?: Partial<UserSettings> | null
): boolean {
  return (
    settings?.locationTrackingEnabled !== false &&
    hasAnsweredLocationConsent(settings)
  )
}

/** Ensure settings always include a full units object, favorites and multiviews. */
export function normalizeUserSettings(
  settings?: Partial<UserSettings> | null
): NormalizedUserSettings {
  const base: Partial<UserSettings> = settings ?? CONFIG.settings.default
  return {
    ...base,
    favorites: Array.isArray(base.favorites) ? base.favorites : [],
    multiviews: normalizeMultiviews(base.multiviews),
    units: normalizeUserUnits(base.units),
    // Dev mode toggle; persisted as camObserverEnabled (→ devMode rename planned).
    camObserverEnabled: base.camObserverEnabled !== false,
    // Location tracking; opt-out, but off until the location dialog is
    // answered.
    locationTrackingEnabled: isLocationTrackingOn(base),
    // Base map style; satellite unless the user explicitly picked the
    // minimal style ('default' is the persisted value, not the default pick).
    mapStyleMode: base.mapStyleMode === 'default' ? 'default' : 'satellite',
  }
}

/** Just the given settings. */
export function pickSettings(
  settings: UserSettings,
  keys: readonly (keyof UserSettings)[]
): Partial<UserSettings> {
  return Object.fromEntries(keys.map((key) => [key, settings[key]]))
}

/** User-level access to dev mode features (`calibrationReporter` on User). */
export function hasDevModeAccess(user: {
  calibrationReporter?: boolean
}): boolean {
  return user.calibrationReporter === true
}

/** Whether dev mode is toggled on in settings. */
function isDevModeEnabled(user: {
  settings?: Partial<UserSettings> | null
}): boolean {
  return normalizeUserSettings(user.settings).camObserverEnabled
}

/** Access granted and dev mode toggled on. */
export function isDevModeActive(user: {
  calibrationReporter?: boolean
  settings?: Partial<UserSettings> | null
}): boolean {
  return hasDevModeAccess(user) && isDevModeEnabled(user)
}
