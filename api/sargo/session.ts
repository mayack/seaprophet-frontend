import 'server-only'

import { cookies } from 'next/headers'
import { CONFIG } from '@/constants/config'
import { normalizeUserSettings } from '@/lib/userSettings'
import { sargoClient } from './client'
import { readSargoOptions, writeSargoOptions } from './cookies'
import type { User } from './interfaces/user'
import { isAppError } from '@/utils/error'

// Server-only helper, deliberately NOT in a 'use server' file: every export of
// one becomes a Server Action any browser can call directly.

// Reads user data from the signed TOKEN_SARGO_OPTIONS cookie (fast path; see
// cookies.ts). The cookie is written on sign-in and updated on every settings
// mutation, so it's fresh enough for page-render reads. When it is missing,
// unsigned, or signed for another token, Sargo is asked instead (/users/me),
// which verifies the JWT.
export async function getCurrentUser(): Promise<User | null> {
  const cookieStore = await cookies()

  // Must have a JWT at all — if it's gone the session is dead.
  const jwt = cookieStore.get(CONFIG.api.tokens.sargo.key)?.value
  if (!jwt) return null

  const cached = await readSargoOptions()
  if (cached?.username && 'calibrationReporter' in cached) {
    return {
      id: cached.id,
      username: cached.username,
      email: cached.email || '',
      settings: normalizeUserSettings(cached.settings),
      calibrationReporter: !!cached.calibrationReporter,
    }
  }

  // Cookie missing or invalid — fetch from Sargo and populate it.
  try {
    const freshUser = await sargoClient.getCurrentUser()
    if (!freshUser) return null

    const userData: User = {
      id: freshUser.id,
      username: freshUser.username || '',
      email: freshUser.email || '',
      settings: normalizeUserSettings(freshUser.settings),
      calibrationReporter: !!freshUser.calibrationReporter,
    }

    // Best-effort cookie refresh (no-op in Server Component render context).
    await writeSargoOptions(userData)

    return userData
  } catch (error) {
    const isAuthError = isAppError(error, 'auth')
    if (isAuthError) return null

    console.error('Sargo unreachable and no cookie cache:', error)
    return null
  }
}
