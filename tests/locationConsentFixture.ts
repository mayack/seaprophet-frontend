import type { LocationConsent } from '@/api/sargo/interfaces/user'
import { LOCATION_CONSENT_VERSION } from '@/lib/userSettings'

/** Settings of a user who has answered the location dialog (allowed). */
export const ANSWERED: { locationConsent: LocationConsent } = {
  locationConsent: {
    choice: 'allowed',
    version: LOCATION_CONSENT_VERSION,
    at: '2026-12-18T00:00:00.000Z',
  },
}
