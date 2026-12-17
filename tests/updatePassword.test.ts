import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updatePassword } from '@/api/sargo/actions/user'
import { readSargoOptions, writeSargoOptions } from '@/api/sargo/cookies'
import { CONFIG } from '@/constants/config'

const jar = vi.hoisted(() => new Map<string, string>())

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: ({ name, value }: { name: string; value: string }) =>
      void jar.set(name, value),
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/api/sargo/client', () => ({
  sargoClient: { changePassword: async () => ({ jwt: 'new-jwt' }) },
}))

describe('updatePassword', () => {
  beforeEach(() => {
    vi.stubEnv('SESSION_COOKIE_SECRET', 'test-secret')
    jar.clear()
    jar.set(CONFIG.api.tokens.sargo.key, 'old-jwt')
  })

  afterEach(() => vi.unstubAllEnvs())

  it('keeps the user snapshot valid under the rotated token', async () => {
    await writeSargoOptions({
      id: 7,
      username: 'ana',
      calibrationReporter: true,
    })

    const form = new FormData()
    form.set('currentPassword', 'old-pass')
    form.set('newPassword', 'new-pass')
    form.set('confirmPassword', 'new-pass')
    expect(await updatePassword(null, form)).toEqual({ success: true })

    expect(jar.get(CONFIG.api.tokens.sargo.key)).toBe('new-jwt')
    expect(await readSargoOptions()).toMatchObject({
      id: 7,
      username: 'ana',
      calibrationReporter: true,
    })
  })
})
