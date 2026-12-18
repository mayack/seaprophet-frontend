import 'server-only'

import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { CONFIG } from '@/constants/config'
import { normalizeUserSettings } from '@/lib/userSettings'
import type { User } from './interfaces/user'

// The shape persisted in the TOKEN_SARGO_OPTIONS cookie — the fast-path
// snapshot getCurrentUser() reads on every render. Keep it in lockstep with
// what getCurrentUser() expects so no field silently disappears on a write.
export type SargoOptions = Pick<
  User,
  'id' | 'username' | 'email' | 'settings' | 'calibrationReporter'
>

// The snapshot decides who the user is and whether they get dev mode, and
// nothing else on a normal request checks the Sargo JWT. As plain JSON anyone
// could write it by hand (with any JWT-shaped token beside it) and be treated
// as signed in, calibration reporter included. So it is signed with a
// server-only secret, over the snapshot AND the JWT it was issued with: a
// snapshot only counts next to that exact token. Anything that fails the
// check is ignored, and getCurrentUser() asks Sargo, which does verify the
// token. Without SESSION_COOKIE_SECRET nothing is signed or trusted, so every
// request asks Sargo: slower, never unsafe.
//
// Format: "v1.<base64url JSON>.<base64url HMAC-SHA256>".

const FORMAT = 'v1'

function signingSecret(): string | null {
  return process.env.SESSION_COOKIE_SECRET || null
}

function mac(secret: string, body: string, jwt: string): Buffer {
  return createHmac('sha256', secret)
    .update(`${FORMAT}.${body}.${jwt}`)
    .digest()
}

async function currentJwt(): Promise<string | null> {
  const cookieStore = await cookies()
  return cookieStore.get(CONFIG.api.tokens.sargo.key)?.value || null
}

/**
 * The cached user snapshot, or null if absent, unsigned, signed for another
 * token, or corrupt.
 */
export async function readSargoOptions(): Promise<Partial<SargoOptions> | null> {
  const secret = signingSecret()
  const jwt = await currentJwt()
  if (!secret || !jwt) return null

  const cookieStore = await cookies()
  const raw = cookieStore.get(CONFIG.api.tokens.sargoOptions.key)?.value
  const [format, body, signature, ...rest] = raw?.split('.') ?? []
  if (format !== FORMAT || !body || !signature || rest.length) return null

  const expected = mac(secret, body, jwt)
  const given = Buffer.from(signature, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null
  }

  try {
    return JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as Partial<SargoOptions>
  } catch (error) {
    console.error('Failed to parse sargoOptions cookie:', error)
    return null
  }
}

function serialize(data: Partial<SargoOptions>): string {
  return JSON.stringify({
    id: data.id,
    username: data.username,
    email: data.email,
    settings: normalizeUserSettings(data.settings),
    calibrationReporter: !!data.calibrationReporter,
  })
}

// Best-effort: getCurrentUser() runs in Server Components where Next.js
// forbids cookie writes. Callers that are server actions still get the write;
// render-time callers fall through harmlessly.
async function setCookie(
  data: Partial<SargoOptions>,
  jwt: string | null
): Promise<void> {
  const secret = signingSecret()
  if (!secret || !jwt) return
  const body = Buffer.from(serialize(data), 'utf8').toString('base64url')
  const signature = mac(secret, body, jwt).toString('base64url')
  try {
    const cookieStore = await cookies()
    cookieStore.set({
      name: CONFIG.api.tokens.sargoOptions.key,
      value: `${FORMAT}.${body}.${signature}`,
      ...CONFIG.api.tokens.sargoOptions.options,
    })
  } catch {
    // Server Component context — cookie write not allowed, that's fine.
  }
}

/**
 * Overwrite the cached snapshot wholesale (sign-in, full refresh). Pass `jwt`
 * when the token was set in this same request (sign-in), since the cookie
 * store may not read it back yet.
 */
export async function writeSargoOptions(
  data: Partial<SargoOptions>,
  jwt?: string
): Promise<void> {
  await setCookie(data, jwt ?? (await currentJwt()))
}

/**
 * Merge a patch onto the existing snapshot, then persist. Mutations that only
 * know part of the user (a new username, new settings, new favorites) use this
 * so untouched fields — notably `calibrationReporter` — survive the write.
 * With no valid snapshot to merge onto, nothing is written: a partial one
 * would read back as `calibrationReporter: false`, so getCurrentUser() is left
 * to rebuild it from Sargo instead.
 */
export async function mergeSargoOptions(
  patch: Partial<SargoOptions>
): Promise<void> {
  const existing = await readSargoOptions()
  if (!existing) return
  await setCookie({ ...existing, ...patch }, await currentJwt())
}
