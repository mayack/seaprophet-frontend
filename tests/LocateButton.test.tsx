// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { updateUserSettings } from '@/api/sargo/actions/user'
import { LocateButton } from '@/components/maps/LocateButton'
import type { LocationState } from '@/components/maps/utils'
import { TooltipProvider } from '@/components/ui/tooltip'
import { UserProvider, useUser } from '@/contexts/UserContext'
import { normalizeUserSettings } from '@/lib/userSettings'
import { ANSWERED } from './locationConsentFixture'

vi.mock('mapbox-gl', () => ({ default: {} }))
vi.mock('@/api/sargo/actions/user', () => ({ updateUserSettings: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const onRecenter = vi.fn()
const onRequestLocation = vi.fn()

function Button({ state }: { state: LocationState }): React.JSX.Element {
  const { userData } = useUser()
  return (
    <TooltipProvider>
      <LocateButton
        trackingEnabled={
          normalizeUserSettings(userData.settings).locationTrackingEnabled
        }
        locationState={state}
        retryCount={0}
        onRecenter={onRecenter}
        onRequestLocation={onRequestLocation}
      />
    </TooltipProvider>
  )
}

function show(locationTrackingEnabled: boolean, state: LocationState): void {
  const settings = normalizeUserSettings({
    ...ANSWERED,
    locationTrackingEnabled,
  })
  render(
    <UserProvider initialUserData={{ username: 'ana', email: '', settings }}>
      <Button state={state} />
    </UserProvider>
  )
}

const press = (name: string): void =>
  void fireEvent.click(screen.getByRole('button', { name }))

describe('LocateButton', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('finds the user, or goes back to them once found', () => {
    show(true, 'idle')
    press('Show your location')
    expect(onRequestLocation).toHaveBeenCalledOnce()
    cleanup()

    show(true, 'off-center')
    press('Center on your location')
    expect(onRecenter).toHaveBeenCalledOnce()
    expect(onRequestLocation).toHaveBeenCalledOnce()
  })

  it('explains how to unblock location when the browser blocks it', () => {
    show(true, 'permission-denied')
    press('Location access denied')
    expect(onRecenter).not.toHaveBeenCalled()
    expect(onRequestLocation).not.toHaveBeenCalled()
    expect(
      screen.getByRole('dialog', { name: 'Location is blocked' })
    ).toBeTruthy()
  })

  it('asks first while tracking is off, and turns it on only if agreed', async () => {
    vi.mocked(updateUserSettings).mockResolvedValue({
      success: true,
      settings: normalizeUserSettings({
        ...ANSWERED,
        locationTrackingEnabled: true,
      }),
    })
    show(false, 'idle')
    press('Enable location tracking')
    press('Not now')
    expect(updateUserSettings).not.toHaveBeenCalled()

    press('Enable location tracking')
    await act(async () => press('Allow location'))
    expect(updateUserSettings).toHaveBeenCalledExactlyOnceWith({
      locationTrackingEnabled: true,
      locationConsent: expect.objectContaining({ choice: 'allowed' }),
    })
    // The map reacts to the setting by itself.
    expect(onRequestLocation).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Show your location' })
    ).toBeTruthy()
  })
})
