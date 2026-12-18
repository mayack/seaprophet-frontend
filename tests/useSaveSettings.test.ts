// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { updateUserSettings } from '@/api/sargo/actions/user'
import { useSaveSettings } from '@/hooks/useSaveSettings'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'
import { normalizeUserSettings } from '@/lib/userSettings'
import { renderWithUser } from './renderWithUser'
import { ANSWERED } from './locationConsentFixture'

vi.mock('@/api/sargo/actions/user', () => ({ updateUserSettings: vi.fn() }))
vi.mock('@/lib/recoverFromDeploySkew', () => ({
  recoverFromDeploySkew: vi.fn(() => false),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

type SaveResult = Awaited<ReturnType<typeof updateUserSettings>>

/** Saves wait until settled by hand, in any order. */
function setup() {
  const settle: PromiseWithResolvers<SaveResult>[] = []
  vi.mocked(updateUserSettings).mockImplementation(() => {
    const pending = Promise.withResolvers<SaveResult>()
    settle.push(pending)
    return pending.promise
  })
  const { result } = renderWithUser(
    { favorites: [1], ...ANSWERED },
    useSaveSettings
  )
  return {
    save: (...args: Parameters<typeof result.current.hook.save>) =>
      act(() => void result.current.hook.save(...args)),
    isSaving: (...args: Parameters<typeof result.current.hook.isSaving>) =>
      result.current.hook.isSaving(...args),
    shown: () => result.current.shown,
    succeed: (call: number, settings = {}) =>
      act(async () =>
        settle[call].resolve({
          success: true,
          settings: normalizeUserSettings(settings),
        })
      ),
    refuse: (call: number, error: string) =>
      act(async () => settle[call].resolve({ success: false, error })),
    crash: (call: number, error: unknown) =>
      act(async () => settle[call].reject(error)),
  }
}

const peniche = { latitude: 39.36, longitude: -9.38, name: 'Peniche' }

describe('useSaveSettings', () => {
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('shows the change at once and sends only that', async () => {
    const { save, isSaving, shown, succeed } = setup()
    save({ mapStyleMode: 'default' }, { success: 'Map style updated' })

    expect(shown().mapStyleMode).toBe('default')
    expect(updateUserSettings).toHaveBeenCalledWith({ mapStyleMode: 'default' })
    expect(isSaving('mapStyleMode')).toBe(true)
    expect(isSaving('homeSpot')).toBe(false)

    await succeed(0, { mapStyleMode: 'default' })
    expect(isSaving('mapStyleMode')).toBe(false)
    expect(toast.success).toHaveBeenCalledWith('Map style updated')
    expect(shown().favorites).toEqual([1])
  })

  it('goes back when the save is refused', async () => {
    const { save, isSaving, shown, refuse } = setup()
    save({ homeSpot: peniche }, { success: 'Saved' })
    expect(shown().homeSpot).toEqual(peniche)

    await refuse(0, 'Sargo is down')
    expect(shown().homeSpot).toBeUndefined()
    expect(isSaving('homeSpot')).toBe(false)
    expect(toast.error).toHaveBeenCalledWith('Sargo is down')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('goes back when the request fails, with a message for the user', async () => {
    const { save, shown, crash } = setup()
    const messages = { success: 'Saved', error: 'Could not save it' }
    save({ locationTrackingEnabled: false }, messages)
    await crash(0, new Error('offline'))
    expect(toast.error).toHaveBeenLastCalledWith('offline')

    save({ locationTrackingEnabled: false }, messages)
    await crash(1, 'not an Error')
    expect(toast.error).toHaveBeenLastCalledWith('Could not save it')
    expect(shown().locationTrackingEnabled).toBe(true)
  })

  it('leaves everything alone when the page is reloading', async () => {
    vi.mocked(recoverFromDeploySkew).mockReturnValueOnce(true)
    const { save, shown, crash } = setup()
    save({ mapStyleMode: 'default' }, { success: 'Saved' })
    await crash(0, new Error('Failed to find Server Action'))
    expect(shown().mapStyleMode).toBe('default')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('undoes only its own change when another one succeeded meanwhile', async () => {
    const { save, isSaving, shown, succeed, refuse } = setup()
    save({ locationTrackingEnabled: false }, { success: 'Off' })
    save({ mapStyleMode: 'default' }, { success: 'Saved' })

    await succeed(1, { mapStyleMode: 'default' })
    expect(shown().locationTrackingEnabled).toBe(false)
    expect(isSaving('locationTrackingEnabled')).toBe(true)

    await refuse(0, 'Sargo is down')
    expect(shown()).toMatchObject({
      locationTrackingEnabled: true,
      mapStyleMode: 'default',
    })
  })
})
