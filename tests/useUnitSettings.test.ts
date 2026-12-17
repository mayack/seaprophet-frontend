// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateUserSettings } from '@/api/sargo/actions/user'
import { DEFAULT_UNITS, type UserUnits } from '@/constants/units'
import { useSaveSettings } from '@/hooks/useSaveSettings'
import { useUnitSettings } from '@/hooks/useUnitSettings'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'
import { normalizeUserSettings } from '@/lib/userSettings'
import { renderWithUser } from './renderWithUser'

vi.mock('@/api/sargo/actions/user', () => ({ updateUserSettings: vi.fn() }))
vi.mock('@/lib/recoverFromDeploySkew', () => ({
  recoverFromDeploySkew: vi.fn(() => false),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

type SaveResult = Awaited<ReturnType<typeof updateUserSettings>>

const request = vi.mocked(updateUserSettings)

/** A save that finishes, successfully, only when told to. */
function heldSave(): () => Promise<void> {
  let finish = (): void => {}
  request.mockImplementationOnce(
    (patch) =>
      new Promise<SaveResult>((resolve) => {
        finish = () =>
          resolve({ success: true, settings: normalizeUserSettings(patch) })
      })
  )
  return () => act(async () => finish())
}

const wait = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

function setup() {
  const { result, unmount } = renderWithUser({ favorites: [1] }, () => ({
    units: useUnitSettings(),
    settings: useSaveSettings(),
  }))
  return {
    unmount,
    change: (unit: keyof UserUnits, value: string): void =>
      act(() => result.current.hook.units.changeUnit(unit, value)),
    save: (...args: Parameters<typeof result.current.hook.settings.save>) =>
      act(() => void result.current.hook.settings.save(...args)),
    shown: () => result.current.shown,
  }
}

describe('useUnitSettings', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    request.mockImplementation(async (patch) => ({
      success: true,
      settings: normalizeUserSettings(patch),
    }))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.resetAllMocks()
  })

  it('shows a change at once and saves it a second later', async () => {
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    expect(shown().units.wind_speed).toBe('mph')

    await wait(999)
    expect(request).not.toHaveBeenCalled()
    await wait(1)
    expect(request).toHaveBeenCalledOnce()
    expect(toast.success).toHaveBeenCalledOnce()
  })

  it('saves quick changes together, and only the units', async () => {
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(500)
    change('temperature', 'fahrenheit')
    // Each change restarts the wait.
    await wait(999)
    expect(request).not.toHaveBeenCalled()
    await wait(1)

    expect(request).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledWith({
      units: {
        ...DEFAULT_UNITS,
        wind_speed: 'mph',
        temperature: 'fahrenheit',
      },
    })
    expect(shown().favorites).toEqual([1])
  })

  it('does not save when the change was undone in time', async () => {
    const { change } = setup()
    change('wind_speed', 'mph')
    change('wind_speed', DEFAULT_UNITS.wind_speed)
    await wait(2000)
    expect(request).not.toHaveBeenCalled()
  })

  it('goes back to the last saved units when the save is refused', async () => {
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(1000)

    request.mockResolvedValueOnce({ success: false, error: 'Sargo is down' })
    change('wind_speed', 'kph')
    await wait(1000)

    expect(toast.error).toHaveBeenCalledWith('Sargo is down')
    expect(shown().units.wind_speed).toBe('mph')
  })

  it('goes back when the request itself fails', async () => {
    request.mockRejectedValueOnce(new Error('offline'))
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(1000)
    expect(toast.error).toHaveBeenCalledWith('offline')
    expect(shown().units).toEqual(DEFAULT_UNITS)
  })

  it('leaves everything alone when the page is reloading', async () => {
    request.mockRejectedValueOnce(new Error('Failed to find Server Action'))
    vi.mocked(recoverFromDeploySkew).mockReturnValueOnce(true)
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(5000)
    expect(request).toHaveBeenCalledOnce()
    expect(toast.error).not.toHaveBeenCalled()
    expect(shown().units.wind_speed).toBe('mph')
  })

  it('keeps a change made during a save, and saves it next', async () => {
    const finishFirst = heldSave()
    const { change, shown } = setup()
    change('wind_speed', 'mph')
    await wait(1000)
    change('wind_speed', 'kph')
    await wait(1000)
    // One save at a time: the second waits for the first.
    expect(request).toHaveBeenCalledOnce()

    await finishFirst()
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1][0].units?.wind_speed).toBe('kph')
    expect(shown().units.wind_speed).toBe('kph')
    expect(toast.success).toHaveBeenCalledOnce()
  })

  it('saves a waiting change when the settings close', () => {
    const { change, unmount } = setup()
    change('wind_speed', 'mph')
    unmount()
    expect(request).toHaveBeenCalledOnce()
    expect(request.mock.calls[0][0].units?.wind_speed).toBe('mph')
  })

  it('keeps and saves a unit changed while another setting saves', async () => {
    const finishSwitch = heldSave()
    const { change, save, shown } = setup()
    save({ locationTrackingEnabled: false }, { success: 'Off' })
    change('wind_speed', 'mph')
    await finishSwitch()
    await wait(1000)

    expect(request.mock.calls.map(([patch]) => patch)).toEqual([
      { locationTrackingEnabled: false },
      { units: { ...DEFAULT_UNITS, wind_speed: 'mph' } },
    ])
    expect(shown()).toMatchObject({
      locationTrackingEnabled: false,
      units: { wind_speed: 'mph' },
    })
  })
})
