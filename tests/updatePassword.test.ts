import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updatePassword } from '@/api/sargo/actions/user'
import { readSargoOptions, writeSargoOptions } from '@/api/sargo/cookies'
import { CONFIG } from '@/constants/config'
import { AppError } from '@/utils/error'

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
const changePassword = vi.hoisted(() => vi.fn())
vi.mock('@/api/sargo/client', () => ({ sargoClient: { changePassword } }))

describe('updatePassword', () => {
  beforeEach(() => {
    vi.stubEnv('SESSION_COOKIE_SECRET', 'test-secret')
    jar.clear()
    jar.set(CONFIG.api.tokens.sargo.key, 'old-jwt')
    changePassword.mockResolvedValue({ jwt: 'new-jwt' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('keeps the user snapshot valid under the rotated token', async () => {
    await writeSargoOptions({
      id: 7,
      username: 'ana',
      calibrationReporter: true,
    })

    expect(await updatePassword(null, passwordForm())).toEqual({
      success: true,
    })

    expect(jar.get(CONFIG.api.tokens.sargo.key)).toBe('new-jwt')
    expect(await readSargoOptions()).toMatchObject({
      id: 7,
      username: 'ana',
      calibrationReporter: true,
    })
  })

  it.each([
    [new AppError('Bad', 'auth'), 'Current password is incorrect.'],
    [new AppError('Down', 'network'), 'Check your connection and try again.'],
    [new Error('Odd'), 'Failed to update password. Please try again.'],
  ])('explains a failure (%s)', async (error, message) => {
    changePassword.mockRejectedValue(error)
    expect(await updatePassword(null, passwordForm())).toEqual({
      error: message,
    })
  })
})

function passwordForm(): FormData {
  const form = new FormData()
  form.set('currentPassword', 'old-pass')
  form.set('newPassword', 'new-pass')
  form.set('confirmPassword', 'new-pass')
  return form
}
