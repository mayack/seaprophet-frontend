// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  updatePassword,
  updateUsername,
  updateUserSettings,
} from '@/api/sargo/actions/user'
import { SettingsForm } from '@/components/settings/SettingsForm'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { HomeSpotProvider } from '@/contexts/HomeSpotContext'
import { UserProvider } from '@/contexts/UserContext'
import { normalizeUserSettings } from '@/lib/userSettings'
import { ANSWERED } from './locationConsentFixture'

vi.mock('@/api/sargo/actions/user', () => ({
  updatePassword: vi.fn(),
  updateUsername: vi.fn(),
  updateUserSettings: vi.fn(),
}))
vi.mock('@/api/polvo/actions/camHealth', () => ({
  getCameraHealth: vi.fn(() => new Promise(() => {})),
  runCameraHealth: vi.fn(),
}))
vi.mock('next/image', () => ({ default: () => null }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function open({ devAccess = false } = {}): void {
  const user = {
    username: 'ana',
    email: '',
    calibrationReporter: devAccess,
    settings: normalizeUserSettings(ANSWERED),
  }
  render(
    <UserProvider initialUserData={user}>
      <HomeSpotProvider>
        <Dialog open>
          <DialogContent>
            <SettingsForm />
          </DialogContent>
        </Dialog>
      </HomeSpotProvider>
    </UserProvider>
  )
}

const tab = (name: string): HTMLElement | null =>
  within(screen.getByRole('navigation')).queryByRole('button', { name })

const goTo = (name: string): void => void fireEvent.click(tab(name)!)

/** The tab panel around some text: `inert` unless its tab is the open one. */
const isShown = (text: string): boolean =>
  screen.getByText(text).closest('[inert]') === null

const changeButton = (label: string): HTMLElement =>
  within(
    screen.getByText(label).closest<HTMLElement>('[data-slot="field"]')!
  ).getByText('Change')

describe('SettingsForm', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      }
    )
    vi.mocked(updateUserSettings).mockImplementation(async (patch) => ({
      success: true,
      settings: normalizeUserSettings(patch),
    }))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('shows one tab at a time, starting with General', () => {
    open()
    expect(isShown('Map style')).toBe(true)
    expect(isShown('Wind speed')).toBe(false)

    goTo('Units')
    expect(isShown('Map style')).toBe(false)
    expect(isShown('Wind speed')).toBe(true)

    goTo('Account')
    expect(isShown('Password')).toBe(true)
  })

  it('saves a switch and a unit, each on its own', async () => {
    open()
    fireEvent.click(screen.getByRole('switch', { name: 'Location tracking' }))
    expect(updateUserSettings).toHaveBeenLastCalledWith({
      locationTrackingEnabled: false,
    })

    goTo('Units')
    fireEvent.click(screen.getByRole('tab', { name: 'mph' }))
    // Closing the settings saves the unit without waiting.
    cleanup()
    expect(updateUserSettings).toHaveBeenLastCalledWith({
      units: expect.objectContaining({ wind_speed: 'mph' }),
    })
  })

  it('offers dev mode and its camera tab only with access', () => {
    open()
    expect(tab('Cameras')).toBeNull()
    cleanup()

    open({ devAccess: true })
    goTo('Cameras')
    expect(isShown('Map style')).toBe(false)

    // Turning dev mode off takes the tab away and lands back on General.
    fireEvent.click(screen.getByRole('switch', { name: 'Dev mode' }))
    expect(tab('Cameras')).toBeNull()
    expect(isShown('Map style')).toBe(true)
  })

  it('changes the username, then shows the new one', async () => {
    vi.mocked(updateUsername)
      .mockResolvedValueOnce({ error: 'Already taken' })
      .mockResolvedValueOnce({ success: true, username: 'ana2' })
    open()
    goTo('Account')
    fireEvent.click(changeButton('Username'))

    const submit = (): Promise<void> =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Update username' }))
      })
    await submit()
    expect((await screen.findByRole('alert')).textContent).toBe('Already taken')

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ana2' } })
    await submit()
    const sent = vi.mocked(updateUsername).mock.lastCall?.[1]
    expect(sent?.get('username')).toBe('ana2')
    await waitFor(() =>
      expect(screen.queryByText('Change username')).toBeNull()
    )
    expect(screen.getByText('ana2')).toBeTruthy()
  })

  it('sends all three password fields', async () => {
    vi.mocked(updatePassword).mockResolvedValue({ success: true })
    open()
    goTo('Account')
    fireEvent.click(changeButton('Password'))

    const values = {
      'Current password': 'old-pass',
      'New password': 'new-pass',
      'Confirm new password': 'new-pass',
    }
    for (const [label, value] of Object.entries(values)) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    }
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
    })

    const sent = vi.mocked(updatePassword).mock.lastCall?.[1]
    expect(Object.fromEntries(sent ?? [])).toEqual({
      currentPassword: 'old-pass',
      newPassword: 'new-pass',
      confirmPassword: 'new-pass',
    })
    await waitFor(() =>
      expect(screen.queryByText('Change password')).toBeNull()
    )
  })
})
