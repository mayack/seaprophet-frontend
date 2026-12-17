// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateUserSettings } from '@/api/sargo/actions/user'
import type { UserSettings } from '@/api/sargo/interfaces/user'
import { useDebouncedSettingsSave } from '@/hooks/useDebouncedSettingsSave'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'
import { normalizeUserSettings } from '@/lib/userSettings'

vi.mock('@/api/sargo/actions/user', () => ({ updateUserSettings: vi.fn() }))
vi.mock('@/lib/recoverFromDeploySkew', () => ({
  recoverFromDeploySkew: vi.fn(() => false),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

type SaveResult = Awaited<ReturnType<typeof updateUserSettings>>

const save = vi.mocked(updateUserSettings)
const initial = normalizeUserSettings({ favorites: [1] })

const saved = (settings: UserSettings): SaveResult => ({
  success: true,
  settings: normalizeUserSettings(settings),
  user: { username: 'ana', email: '', settings },
})

/** A save that finishes only when told to. */
function heldSave(): (result: SaveResult) => Promise<void> {
  let finish: (result: SaveResult) => void = () => {}
  save.mockImplementationOnce(
    () => new Promise((resolve) => (finish = resolve))
  )
  return (result) => act(async () => finish(result))
}

const wait = (ms: number): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

function setup() {
  const updateUser = vi.fn()
  const { result, unmount } = renderHook(() =>
    useDebouncedSettingsSave(initial, updateUser)
  )
  const change = (unit: keyof UserSettings['units'], value: string): void =>
    act(() => result.current.handleUnitChange(unit, value))
  /** The units the app is showing: what the hook last pushed to the context. */
  const shown = (): UserSettings['units'] =>
    updateUser.mock.lastCall?.[0].settings.units
  return { change, shown, unmount }
}

describe('useDebouncedSettingsSave', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    save.mockImplementation(async (settings) => saved(settings))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.resetAllMocks()
  })

  it('shows a change at once and saves it a second later', async () => {
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    expect(shown().wind_speed).toBe('mph')

    await wait(999)
    expect(save).not.toHaveBeenCalled()
    await wait(1)
    expect(save).toHaveBeenCalledOnce()
    expect(toast.success).toHaveBeenCalledOnce()
  })

  it('saves quick changes together, keeping the other settings', async () => {
    const { change } = setup()
    change('wind_speed', 'mph')
    await wait(500)
    change('temperature', 'fahrenheit')
    await wait(1000)

    expect(save).toHaveBeenCalledOnce()
    expect(save).toHaveBeenCalledWith({
      ...initial,
      units: { ...initial.units, wind_speed: 'mph', temperature: 'fahrenheit' },
    })
  })

  it('does not save when the change was undone in time', async () => {
    const { change } = setup()
    change('wind_speed', 'mph')
    change('wind_speed', initial.units.wind_speed)
    await wait(2000)
    expect(save).not.toHaveBeenCalled()
  })

  it('goes back to the last saved units when the save is refused', async () => {
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(1000)

    save.mockResolvedValueOnce({ success: false, error: 'Sargo is down' })
    change('wind_speed', 'kph')
    await wait(1000)

    expect(toast.error).toHaveBeenCalledWith('Sargo is down')
    expect(shown().wind_speed).toBe('mph')
  })

  it('goes back when the request itself fails', async () => {
    save.mockRejectedValueOnce(new Error('offline'))
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(1000)
    expect(toast.error).toHaveBeenCalledWith('offline')
    expect(shown()).toEqual(initial.units)
  })

  it('shows no error when the page is reloading into a new build', async () => {
    save.mockRejectedValueOnce(new Error('Failed to find Server Action'))
    vi.mocked(recoverFromDeploySkew).mockReturnValue(true)
    const { change } = setup()
    change('wind_speed', 'mph')
    await act(async () => void (await vi.advanceTimersToNextTimerAsync()))
    expect(recoverFromDeploySkew).toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('keeps a change made during a save, and saves it next', async () => {
    const finishFirst = heldSave()
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(1000)
    change('wind_speed', 'kph')
    await wait(1000)
    // One save at a time: the second waits for the first.
    expect(save).toHaveBeenCalledOnce()

    await finishFirst(saved(save.mock.calls[0][0]))
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1][0].units.wind_speed).toBe('kph')
    expect(shown().wind_speed).toBe('kph')
  })

  it('saves a pending change when the settings close', () => {
    const { change, unmount } = setup()
    change('wind_speed', 'mph')
    unmount()
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0].units.wind_speed).toBe('mph')
  })
})
