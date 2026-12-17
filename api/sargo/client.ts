import { BaseApiClient } from '@/lib/baseApiClient'
import { CONFIG } from '@/constants/config'
import { createError } from '@/utils/error'
import { cookies } from 'next/headers'
import { User, UserAuthResponse, UserSettings } from './interfaces/user'
import type { Spot } from './interfaces/spot'
import { parseSpot } from './parseSpot'
import type { SubmitCamObserverReportInput } from './interfaces/camObserver'

// Strapi populate chain for the full municipality → country location tree.
// Shared so the spot-detail, by-country, and by-id queries can't drift.
const POPULATE_FULL_LOCATION =
  'populate[municipality][populate][district][populate][region][populate][country]'

export class SargoClient extends BaseApiClient {
  constructor() {
    super(CONFIG.api.urls.sargo || '')
  }

  protected async getHeaders(isPublic?: boolean): Promise<HeadersInit> {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }

    if (isPublic) {
      return headers
    }

    const cookieStore = await cookies()
    const sargoToken = cookieStore.get(CONFIG.api.tokens.sargo.key)?.value

    // Authenticated endpoints must NOT silently fall back to an
    // unauthenticated request. The old behaviour returned the bare
    // headers and let Strapi reject with 401 — but for endpoints that
    // happen to allow anonymous access (or worse, write endpoints that
    // were misconfigured to allow it) that masked auth bugs. Fail fast
    // here so callers see an explicit auth error.
    if (!sargoToken || typeof sargoToken !== 'string') {
      throw createError('Missing auth token', 'auth')
    }

    return { ...headers, Authorization: `Bearer ${sargoToken}` }
  }

  // Auth Endpoints (No Caching)
  async login(identifier: string, password: string): Promise<UserAuthResponse> {
    const headers = await this.getHeaders(true)

    return this.fetch(CONFIG.api.endpoints.sargo.auth.login, {
      init: {
        method: 'POST',
        headers,
        body: JSON.stringify({ identifier, password }),
        cache: 'no-store', // No caching for login
      },
    })
  }

  async updateUserProfile(data: {
    username?: string
    settings?: UserSettings
  }): Promise<User> {
    const headers = await this.getHeaders()

    const response = await this.fetch<User>(
      CONFIG.api.endpoints.sargo.user.update,
      {
        init: {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            username: data.username,
            settings: data.settings,
          }),
          cache: 'no-store', // No caching for profile updates
        },
      }
    )
    return response
  }

  async changePassword(data: {
    currentPassword: string
    newPassword: string
    confirmPassword: string
  }): Promise<UserAuthResponse> {
    const headers = await this.getHeaders()

    // Strapi's users-permissions change-password controller responds with
    // a fresh JWT (and the sanitized user). Callers need both so they can
    // rotate the auth cookie — old behaviour dropped the JWT, leaving the
    // pre-change token live in the cookie indefinitely.
    return this.fetch<UserAuthResponse>(
      CONFIG.api.endpoints.sargo.auth.changePassword,
      {
        init: {
          method: 'POST',
          headers,
          body: JSON.stringify(data),
          cache: 'no-store', // No caching for password changes
        },
      }
    )
  }

  // User Endpoints — authenticated, never cached in the shared Data Cache
  // (per-user Authorization header makes that unsafe).
  //
  // Errors are propagated so callers can distinguish 401 (Error with
  // name === 'auth') from network failures. Previously this swallowed all
  // errors and returned null, which made auth/network indistinguishable.
  async getCurrentUser(): Promise<User | null> {
    const headers = await this.getHeaders()

    return await this.fetch<User>(CONFIG.api.endpoints.sargo.user.me, {
      init: {
        headers,
        cache: 'no-store',
      },
    })
  }

  // Spot Endpoints (Longer Caching)
  //
  // Throws on failure (via BaseApiClient) like every other method, so callers
  // get a consistent error contract — the action layer maps it to a response.
  //
  // Looked up by `spot_id` through the list endpoint: Strapi 5's detail
  // endpoint doesn't take a numeric id. Null when there is no such spot.
  async getSpot(id: number, isPublic = true): Promise<Spot | null> {
    const queryParams = new URLSearchParams({
      'filters[spot_id][$eq]': String(id),
      [POPULATE_FULL_LOCATION]: 'true',
      'populate[webcam]': 'true',
    }).toString()

    const endpoint = `${CONFIG.api.endpoints.sargo.spots.list}?${queryParams}`
    const headers = await this.getHeaders(isPublic)

    const response = await this.fetch<{ data: unknown[] }>(endpoint, {
      init: {
        headers,
        next: { revalidate: 3600 },
      },
    })
    return parseSpot(response.data[0])
  }

  async searchSpots(query: string, isPublic = true): Promise<Spot[]> {
    const queryParams = new URLSearchParams({
      'filters[name][$containsi]': query,
      'fields[0]': 'name',
      'fields[1]': 'location_lat',
      'fields[2]': 'location_long',
      'fields[3]': 'spot_id',
      'populate[webcam]': 'true',
      'pagination[pageSize]': '12',
    }).toString()

    const headers = await this.getHeaders(isPublic)

    const response = await this.fetch<{ data: unknown[] }>(
      `${CONFIG.api.endpoints.sargo.spots.list}?${queryParams}`,
      {
        init: {
          headers,
          cache: 'no-store',
        },
      }
    )
    return response.data
      .map(parseSpot)
      .filter((spot): spot is Spot => spot !== null)
  }

  async submitCamObserverReport(
    payload: SubmitCamObserverReportInput
  ): Promise<{ id: string; observedAt: string }> {
    const headers = await this.getHeaders()

    const response = await this.fetch<{
      success?: boolean
      data?: { id: string; observedAt: string }
    }>(CONFIG.api.endpoints.sargo.camObserver.observations, {
      init: {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        cache: 'no-store',
      },
    })

    if (!response?.data?.id) {
      throw createError('Invalid cam observer response', 'unknown')
    }

    return response.data
  }
}

export const sargoClient = new SargoClient()
