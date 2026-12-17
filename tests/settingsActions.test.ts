import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  toggleFavorite,
  updateMultiviews,
  updateUserSettings,
} from '@/api/sargo/actions/user'
import { readSargoOptions, writeSargoOptions } from '@/api/sargo/cookies'
import type { User, UserSettings } from '@/api/sargo/interfaces/user'
import { CONFIG } from '@/constants/config'
import { normalizeUserSettings } from '@/lib/userSettings'

const jar = vi.hoisted(() => new Map<string, string>())
const sargo = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  updateUserProfile: vi.fn(),
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: ({ name, value }: { name: string; value: string }) =>
      void jar.set(name, value),
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/api/sargo/client', () => ({ sargoClient: sargo }))

const ana = { id: 7, username: 'ana', email: 'ana@example.com' }

/** Sargo as it behaves: replaces the whole settings object and echoes it. */
let stored: UserSettings

async function signIn(settings: Partial<UserSettings>): Promise<void> {
  stored = normalizeUserSettings(settings)
  await writeSargoOptions({
    ...ana,
    settings: stored,
    calibrationReporter: true,
  })
}

describe('settings actions', () => {
  beforeEach(() => {
    vi.stubEnv('SESSION_COOKIE_SECRET', 'test-secret')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    jar.clear()
    jar.set(CONFIG.api.tokens.sargo.key, 'jwt')
    sargo.getCurrentUser.mockImplementation(async () => ({
      ...ana,
      settings: stored,
    }))
    sargo.updateUserProfile.mockImplementation(
      async ({ settings }: Pick<User, 'settings'>) => {
        // Slow enough for an unserialized second write to read stale settings.
        await new Promise((resolve) => setTimeout(resolve, 5))
        stored = settings
        return { ...ana, settings }
      }
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    sargo.getCurrentUser.mockReset()
    sargo.updateUserProfile.mockReset()
  })

  describe('updateUserSettings', () => {
    it('saves, and the next page render reads the new settings', async () => {
      await signIn({ favorites: [1] })
      const units = { ...stored.units, wind_speed: 'mps' as const }
      const next = { ...stored, units }

      expect(await updateUserSettings({ units })).toEqual({
        success: true,
        settings: next,
      })
      expect(stored).toEqual(next)
      expect((await readSargoOptions())?.settings).toEqual(next)
    })

    it('keeps a favorite added at the same moment', async () => {
      await signIn({ favorites: [] })
      await Promise.all([
        toggleFavorite(3),
        updateUserSettings({ mapStyleMode: 'default' }),
      ])
      expect(stored).toMatchObject({ favorites: [3], mapStyleMode: 'default' })
    })

    it('keeps dev mode access, which Sargo does not echo back', async () => {
      await signIn({})
      await updateUserSettings(stored)
      expect((await readSargoOptions())?.calibrationReporter).toBe(true)
    })

    it('reports a failed save and leaves the snapshot alone', async () => {
      await signIn({ favorites: [1] })
      const before = await readSargoOptions()
      sargo.updateUserProfile.mockRejectedValue(new Error('Sargo is down'))

      expect(
        await updateUserSettings({ ...stored, favorites: [1, 2] })
      ).toEqual({ success: false, error: 'Sargo is down' })
      expect(await readSargoOptions()).toEqual(before)
    })

    it('treats a reply without a user as a failure', async () => {
      await signIn({})
      sargo.updateUserProfile.mockResolvedValue({})
      expect(await updateUserSettings(stored)).toMatchObject({ success: false })
    })
  })

  describe('toggleFavorite', () => {
    it('adds, then removes', async () => {
      await signIn({ favorites: [1] })
      expect(await toggleFavorite(2)).toMatchObject({
        success: true,
        isFavorite: true,
        favorites: [1, 2],
      })
      expect(await toggleFavorite(1)).toMatchObject({
        success: true,
        isFavorite: false,
        favorites: [2],
      })
      expect(stored.favorites).toEqual([2])
    })

    it('changes nothing else in the settings', async () => {
      await signIn({
        favorites: [],
        mapStyleMode: 'default',
        homeSpot: { latitude: 39.35, longitude: -9.38 },
      })
      const before = stored
      await toggleFavorite(2)
      expect(stored).toEqual({ ...before, favorites: [2] })
    })

    it('keeps both changes when two run at once', async () => {
      await signIn({ favorites: [] })
      await Promise.all([toggleFavorite(1), toggleFavorite(2)])
      expect(stored.favorites).toEqual([1, 2])
    })

    it('still runs after an earlier change failed', async () => {
      await signIn({ favorites: [] })
      sargo.updateUserProfile.mockRejectedValueOnce(new Error('Sargo is down'))
      const [first, second] = await Promise.all([
        toggleFavorite(1),
        toggleFavorite(2),
      ])
      expect(first).toEqual({ success: false, error: 'Sargo is down' })
      expect(second).toMatchObject({ success: true, favorites: [2] })
    })

    it('asks Sargo for the settings when there is no valid snapshot', async () => {
      stored = normalizeUserSettings({ favorites: [8] })
      expect(await toggleFavorite(9)).toMatchObject({ favorites: [8, 9] })
      expect(sargo.getCurrentUser).toHaveBeenCalledOnce()
    })
  })

  describe('updateMultiviews', () => {
    it('applies the change to the stored multiviews', async () => {
      await signIn({ favorites: [1] })
      await updateMultiviews({ type: 'create', id: 'a', name: 'North' })
      await updateMultiviews({ type: 'add-spot', id: 'a', spotId: 4 })
      expect(stored.multiviews).toEqual([
        { id: 'a', name: 'North', spotIds: [4] },
      ])
      expect(stored.favorites).toEqual([1])
    })

    it('returns the reason when a change is refused, saving nothing', async () => {
      await signIn({})
      expect(
        await updateMultiviews({ type: 'rename', id: 'zz', name: 'X' })
      ).toEqual({ success: false, error: 'This multiview no longer exists' })
      expect(sargo.updateUserProfile).not.toHaveBeenCalled()
    })
  })

  it('fits the fullest multiviews in a cookie browsers accept', async () => {
    const { maxMultiviews, maxCams, nameMaxLength } = CONFIG.multiviews
    await signIn({
      multiviews: Array.from({ length: maxMultiviews }, (_, i) => ({
        id: `${i}`.padStart(16, 'x'),
        // Three bytes a character, the most a name of this length can take.
        name: '波'.repeat(nameMaxLength),
        spotIds: Array.from({ length: maxCams }, (_, n) => 10_000 + n),
      })),
    })
    const { key } = CONFIG.api.tokens.sargoOptions
    expect(key.length + (jar.get(key)?.length ?? Infinity)).toBeLessThan(4096)
  })
})
