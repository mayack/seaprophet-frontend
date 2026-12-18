// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UserSettings } from '@/api/sargo/interfaces/user'
import { updateUserSettings } from '@/api/sargo/actions/user'
import { LocationConsentPrompt } from '@/components/common/LocationConsentDialog'
import { UserProvider, useUser } from '@/contexts/UserContext'
import {
  LOCATION_CONSENT_VERSION,
  normalizeUserSettings,
} from '@/lib/userSettings'
import { ANSWERED } from './locationConsentFixture'

vi.mock('@/api/sargo/actions/user', () => ({ updateUserSettings: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

/** Tracking as the app sees it, written where the test can read it. */
function Shown(): React.JSX.Element {
  const on = normalizeUserSettings(
    useUser().userData.settings
  ).locationTrackingEnabled
  return <output data-testid="tracking">{on ? 'on' : 'off'}</output>
}
const tracking = (): string | null => screen.getByTestId('tracking').textContent

function show(settings: Partial<UserSettings>): void {
  vi.mocked(updateUserSettings).mockImplementation(async (patch) => ({
    success: true,
    settings: normalizeUserSettings({ ...settings, ...patch }),
  }))
  render(
    <UserProvider
      initialUserData={{
        username: 'ana',
        email: '',
        settings: normalizeUserSettings(settings),
      }}
    >
      <LocationConsentPrompt />
      <Shown />
    </UserProvider>
  )
}

const dialog = (): HTMLElement | null =>
  screen.queryByRole('dialog', { name: 'Use your location?' })

describe('LocationConsentPrompt', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('asks a user who has never answered, and turns tracking on if allowed', async () => {
    show({})
    expect(dialog()).toBeTruthy()
    expect(tracking()).toBe('off')

    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Allow location' }))
    )
    expect(updateUserSettings).toHaveBeenCalledExactlyOnceWith({
      locationTrackingEnabled: true,
      locationConsent: expect.objectContaining({
        choice: 'allowed',
        version: LOCATION_CONSENT_VERSION,
      }),
    })
    expect(tracking()).toBe('on')
    expect(dialog()).toBeNull()
  })

  it('records "not now" as an answer, so it is asked only once', async () => {
    show({})
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    )
    expect(updateUserSettings).toHaveBeenCalledExactlyOnceWith({
      locationTrackingEnabled: false,
      locationConsent: expect.objectContaining({ choice: 'declined' }),
    })
    expect(dialog()).toBeNull()
  })

  it('closing without an answer saves nothing, so it asks again next visit', async () => {
    show({})
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    )
    expect(updateUserSettings).not.toHaveBeenCalled()
    expect(dialog()).toBeNull()
    expect(tracking()).toBe('off')

    cleanup()
    show({})
    expect(dialog()).toBeTruthy()
  })

  it('asks a user who had tracking on before the dialog existed', () => {
    // Existing users: the old opt-out default saved as true doesn't count
    // as an answer.
    show({ locationTrackingEnabled: true })
    expect(dialog()).toBeTruthy()
  })

  it("doesn't ask again once answered", () => {
    show({ ...ANSWERED, locationTrackingEnabled: false })
    expect(dialog()).toBeNull()
  })

  it('asks again when the wording has a newer version', () => {
    show({ locationConsent: { ...ANSWERED.locationConsent, version: 0 } })
    expect(dialog()).toBeTruthy()
  })
})
