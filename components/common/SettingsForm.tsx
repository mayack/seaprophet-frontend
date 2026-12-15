'use client'

import {
  Fragment,
  useCallback,
  useEffect,
  useState,
  useActionState,
} from 'react'
import Image from 'next/image'
import { useTheme } from 'next-themes'
import { Monitor, Moon, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { SeaProphetLogo } from '@/components/common/SeaProphetLogo'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useUser } from '@/contexts/UserContext'
import { useHomeSpot } from '@/contexts/HomeSpotContext'
import { getHomeSpot } from '@/lib/homeSpot'
import type { UserSettings } from '@/api/sargo/interfaces/user'
import {
  WIND_SPEED_OPTIONS,
  HEIGHT_OPTIONS,
  TEMPERATURE_OPTIONS,
} from '@/constants/units'
import { CONFIG } from '@/constants/config'
import {
  updatePassword,
  updateUsername,
  updateUserSettings,
  type UpdatePasswordState,
  type UpdateUsernameState,
} from '@/api/sargo/actions/user'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'
import {
  hasDevModeAccess,
  normalizeUserSettings,
  type NormalizedUserSettings,
} from '@/lib/userSettings'
import { useDebouncedSettingsSave } from '@/hooks/useDebouncedSettingsSave'
import { CameraHealthPanel } from './CameraHealthPanel'
import { cn } from '@/lib/utils'
import type { MapStyleMode } from '@/types/map'
import thumbMinimalLight from '@/app/thumbnail-minimal-light.webp'
import thumbMinimalDark from '@/app/thumbnail-minimal-dark.webp'
import thumbSatelliteLight from '@/app/thumbnail-satellite-light.webp'
import thumbSatelliteDark from '@/app/thumbnail-satellite-dark.webp'

type SettingsTab = 'general' | 'account' | 'units' | 'cameras'
type AccountEdit = 'username' | 'password' | null

const SETTINGS_TABS = [
  { value: 'general', label: 'General' },
  { value: 'account', label: 'Account' },
  { value: 'units', label: 'Units' },
] as const satisfies readonly { value: SettingsTab; label: string }[]

/** Shown only in dev mode: camera health per provider, from polvo. */
const DEV_SETTINGS_TABS = [
  { value: 'cameras', label: 'Cameras' },
] as const satisfies readonly { value: SettingsTab; label: string }[]

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const

const SETTINGS_TAB_FOCUS =
  'focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'

// Thumbnails follow the app appearance: the light/dark pair is swapped purely
// via the `dark:` variant, so no mount gating is needed.
const MAP_STYLE_OPTIONS = [
  {
    value: 'default',
    label: 'Minimal',
    thumbLight: thumbMinimalLight,
    thumbDark: thumbMinimalDark,
  },
  {
    value: 'satellite',
    label: 'Satellite',
    thumbLight: thumbSatelliteLight,
    thumbDark: thumbSatelliteDark,
  },
] as const satisfies readonly {
  value: MapStyleMode
  label: string
  thumbLight: import('next/image').StaticImageData
  thumbDark: import('next/image').StaticImageData
}[]

const UNIT_SETTINGS = [
  { key: 'wind_speed', label: 'Wind speed', options: WIND_SPEED_OPTIONS },
  { key: 'surf_height', label: 'Surf height', options: HEIGHT_OPTIONS },
  { key: 'swell_height', label: 'Swell height', options: HEIGHT_OPTIONS },
  { key: 'tide_height', label: 'Tide height', options: HEIGHT_OPTIONS },
  { key: 'temperature', label: 'Temperature', options: TEMPERATURE_OPTIONS },
] as const satisfies readonly {
  key: keyof UserSettings['units']
  label: string
  options: readonly { value: string; label: string }[]
}[]

export function SettingsForm(): React.JSX.Element {
  const { userData, updateUser } = useUser()
  const { beginEdit } = useHomeSpot()
  const { theme, setTheme } = useTheme()
  const normalizedSettings = normalizeUserSettings(userData.settings)
  const homeSpot = getHomeSpot(userData.settings)
  const [username, setUsername] = useState(userData.username)
  const [tab, setTab] = useState<SettingsTab>('general')
  const [edit, setEdit] = useState<AccountEdit>(null)
  const [themeMounted, setThemeMounted] = useState(false)
  // Which toggle is mid-save (so only that switch is disabled), or null.
  const [savingKey, setSavingKey] = useState<
    keyof NormalizedUserSettings | null
  >(null)
  const {
    handleUnitChange,
    commitSettings,
    getWorkingSettings,
    syncPersistedSettings,
  } = useDebouncedSettingsSave(normalizedSettings, updateUser)

  const units = normalizedSettings.units
  const devModeEnabled = normalizedSettings.camObserverEnabled
  const devModeAccess = hasDevModeAccess(userData)
  const devModeActive = devModeAccess && devModeEnabled
  const tabs = devModeActive
    ? [...SETTINGS_TABS, ...DEV_SETTINGS_TABS]
    : SETTINGS_TABS
  // Turning dev mode off while on a dev tab lands back on General.
  const activeTab: SettingsTab =
    tab === 'cameras' && !devModeActive ? 'general' : tab
  const locationTrackingEnabled = normalizedSettings.locationTrackingEnabled

  // Defer the first paint a frame so we don't set state synchronously in the
  // effect body (matches the rAF pattern used elsewhere in the app).
  useEffect(() => {
    const raf = requestAnimationFrame(() => setThemeMounted(true))
    return (): void => cancelAnimationFrame(raf)
  }, [])

  const handleUsernameSuccess = useCallback(
    (newUsername: string): void => {
      setUsername(newUsername)
      updateUser({ username: newUsername })
      toast.success('Username updated!')
      setEdit(null)
    },
    [updateUser]
  )

  const handlePasswordSuccess = useCallback((): void => {
    toast.success('Password changed!')
    setEdit(null)
  }, [])

  // Optimistically persist a settings patch: commit locally, save, reconcile
  // with the server response, roll back on failure. Shared by every toggle.
  const persistSettingsPatch = useCallback(
    async (
      patch: Partial<NormalizedUserSettings>,
      successMessage: string
    ): Promise<void> => {
      const previous = getWorkingSettings()
      const newSettings = normalizeUserSettings({ ...previous, ...patch })
      commitSettings(newSettings)

      try {
        const result = await updateUserSettings(newSettings)
        if (!result.success) {
          commitSettings(previous)
          toast.error(result.error || 'Settings could not be saved')
          return
        }
        const persisted = normalizeUserSettings(result.settings ?? newSettings)
        syncPersistedSettings(persisted)
        commitSettings(persisted)
        toast.success(successMessage)
      } catch (error) {
        if (recoverFromDeploySkew(error)) return
        commitSettings(previous)
        toast.error(
          error instanceof Error ? error.message : 'Settings could not be saved'
        )
      }
    },
    [getWorkingSettings, commitSettings, syncPersistedSettings]
  )

  const handleToggle = useCallback(
    async (
      key: 'camObserverEnabled' | 'locationTrackingEnabled',
      enabled: boolean,
      messages: { on: string; off: string }
    ): Promise<void> => {
      setSavingKey(key)
      await persistSettingsPatch(
        { [key]: enabled } as Partial<NormalizedUserSettings>,
        enabled ? messages.on : messages.off
      )
      setSavingKey(null)
    },
    [persistSettingsPatch]
  )

  const handleMapStyleChange = useCallback(
    async (mode: MapStyleMode): Promise<void> => {
      if (getWorkingSettings().mapStyleMode === mode) return
      setSavingKey('mapStyleMode')
      await persistSettingsPatch({ mapStyleMode: mode }, 'Map style updated')
      setSavingKey(null)
    },
    [getWorkingSettings, persistSettingsPatch]
  )

  return (
    <>
      <div className="flex flex-col sm:max-h-[min(32rem,85dvh)] sm:flex-row sm:overflow-hidden">
        <aside className="flex shrink-0 flex-col gap-3 border-b bg-muted/50 p-5 pb-3 sm:w-52 sm:gap-3.25 sm:border-r sm:border-b-0 sm:pb-5">
          <DialogTitle className="font-semibold">Settings</DialogTitle>
          <DialogDescription className="sr-only">
            Manage your account, appearance, and forecast preferences.
          </DialogDescription>
          <nav className="flex gap-1 sm:flex-col">
            {tabs.map(({ value, label }) => (
              <Button
                key={value}
                type="button"
                variant="ghost"
                aria-current={activeTab === value ? 'page' : undefined}
                className={cn(
                  'shrink-0 justify-start hover:bg-foreground/3 dark:hover:bg-foreground/3',
                  SETTINGS_TAB_FOCUS,
                  activeTab === value && 'pointer-events-none bg-foreground/6'
                )}
                onClick={() => setTab(value)}
              >
                {label}
              </Button>
            ))}
          </nav>
          {/* From sm up: at the foot of the sidebar, under the tabs. */}
          <AppVersion className="mt-auto hidden sm:flex" />
        </aside>

        <div className="grid min-h-0 flex-1 overflow-y-auto p-5 sm:p-6 sm:pt-14">
          <div
            inert={activeTab !== 'general'}
            className={cn(
              'col-start-1 row-start-1',
              activeTab !== 'general' && 'pointer-events-none opacity-0'
            )}
          >
            <FieldGroup>
              <Field orientation="horizontal">
                <FieldLabel>Map style</FieldLabel>
                <div className="flex gap-3">
                  <TooltipProvider>
                    {MAP_STYLE_OPTIONS.map(
                      ({ value, label, thumbLight, thumbDark }) => {
                        const selected =
                          normalizedSettings.mapStyleMode === value
                        return (
                          <Tooltip key={value}>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-pressed={selected}
                                  aria-label={label}
                                  disabled={savingKey === 'mapStyleMode'}
                                  onClick={() =>
                                    void handleMapStyleChange(value)
                                  }
                                  className={cn(
                                    'block size-16 overflow-hidden rounded-lg transition-shadow',
                                    SETTINGS_TAB_FOCUS,
                                    // ring-offset keeps a background gap between the
                                    // active ring and the thumbnail so the ring
                                    // doesn't blend into similar image colors.
                                    selected &&
                                      'ring-2 ring-primary ring-offset-2 ring-offset-background'
                                  )}
                                />
                              }
                            >
                              <Image
                                src={thumbLight}
                                alt=""
                                className="size-full object-cover dark:hidden"
                              />
                              <Image
                                src={thumbDark}
                                alt=""
                                className="hidden size-full object-cover dark:block"
                              />
                            </TooltipTrigger>
                            <TooltipContent sideOffset={12}>
                              {label}
                            </TooltipContent>
                          </Tooltip>
                        )
                      }
                    )}
                  </TooltipProvider>
                </div>
              </Field>

              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldLabel>Appearance</FieldLabel>
                {themeMounted ? (
                  <Tabs
                    value={theme || CONFIG.defaultTheme}
                    onValueChange={(value) =>
                      setTheme(value as 'light' | 'dark' | 'system')
                    }
                  >
                    <TabsList>
                      <TooltipProvider>
                        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                          <Tooltip key={value}>
                            <TooltipTrigger
                              render={
                                <TabsTrigger
                                  value={value}
                                  aria-label={label}
                                  className={SETTINGS_TAB_FOCUS}
                                />
                              }
                            >
                              <Icon />
                            </TooltipTrigger>
                            <TooltipContent sideOffset={12}>
                              {label}
                            </TooltipContent>
                          </Tooltip>
                        ))}
                      </TooltipProvider>
                    </TabsList>
                  </Tabs>
                ) : null}
              </Field>

              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldLabel>Home spot</FieldLabel>
                <div className="flex min-w-0 items-center gap-3">
                  <span className="truncate text-sm text-muted-foreground">
                    {homeSpot.name}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => beginEdit('settings')}
                  >
                    Change
                  </Button>
                </div>
              </Field>

              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldLabel htmlFor="location-tracking">
                  Location tracking
                </FieldLabel>
                <Switch
                  id="location-tracking"
                  checked={locationTrackingEnabled}
                  disabled={savingKey === 'locationTrackingEnabled'}
                  onCheckedChange={(enabled) =>
                    void handleToggle('locationTrackingEnabled', enabled, {
                      on: 'Location tracking on',
                      off: 'Location tracking off',
                    })
                  }
                />
              </Field>

              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldLabel htmlFor="dev-mode">Dev mode</FieldLabel>
                <Switch
                  id="dev-mode"
                  checked={devModeEnabled}
                  disabled={
                    !devModeAccess || savingKey === 'camObserverEnabled'
                  }
                  onCheckedChange={(enabled) => {
                    if (!hasDevModeAccess(userData)) return
                    void handleToggle('camObserverEnabled', enabled, {
                      on: 'Dev mode enabled',
                      off: 'Dev mode disabled',
                    })
                  }}
                />
              </Field>

              {/* Phones: the sidebar is a tab strip, so it goes here. */}
              <AppVersion className="justify-center pt-4 sm:hidden" />
            </FieldGroup>
          </div>
          <div
            inert={activeTab !== 'account'}
            className={cn(
              'col-start-1 row-start-1',
              activeTab !== 'account' && 'pointer-events-none opacity-0'
            )}
          >
            <FieldGroup>
              <Field orientation="horizontal">
                <FieldLabel>Username</FieldLabel>
                <div className="flex items-center gap-4">
                  {username}
                  <Button
                    variant="outline"
                    onClick={() => setEdit('username')}
                    size="sm"
                  >
                    Change
                  </Button>
                </div>
              </Field>
              <FieldSeparator />
              <Field orientation="horizontal">
                <FieldLabel>Password</FieldLabel>
                <div className="flex items-center gap-4">
                  <span className="tracking-widest">••••••••</span>
                  <Button
                    variant="outline"
                    onClick={() => setEdit('password')}
                    size="sm"
                  >
                    Change
                  </Button>
                </div>
              </Field>
            </FieldGroup>
          </div>
          <div
            inert={activeTab !== 'units'}
            className={cn(
              'col-start-1 row-start-1',
              activeTab !== 'units' && 'pointer-events-none opacity-0'
            )}
          >
            <FieldGroup>
              {UNIT_SETTINGS.map(({ key, label, options }, index) => (
                <Fragment key={key}>
                  {index > 0 ? <FieldSeparator /> : null}
                  <Field orientation="horizontal">
                    <FieldLabel>{label}</FieldLabel>
                    <Tabs
                      value={units[key]}
                      onValueChange={(value) => handleUnitChange(key, value)}
                    >
                      <TabsList>
                        {options.map((option) => (
                          <TabsTrigger
                            key={option.value}
                            value={option.value}
                            className={SETTINGS_TAB_FOCUS}
                          >
                            {option.label}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </Tabs>
                  </Field>
                </Fragment>
              ))}
            </FieldGroup>
          </div>
          {devModeActive ? (
            // `hidden`, not opacity like the tabs above: the panels share one
            // grid cell, so the tallest sets every tab's height, and the camera
            // list would leave the others scrolling into empty space. Stays
            // mounted, so its state survives switching tabs.
            <div
              inert={activeTab !== 'cameras'}
              className={cn(
                'col-start-1 row-start-1',
                activeTab !== 'cameras' && 'hidden'
              )}
            >
              <CameraHealthPanel active={activeTab === 'cameras'} />
            </div>
          ) : null}
        </div>
      </div>

      <Dialog
        open={edit !== null}
        onOpenChange={(open) => {
          if (!open) setEdit(null)
        }}
      >
        <DialogContent className="max-w-[min(24rem,calc(90%-1.8rem))] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {edit === 'password' ? 'Change password' : 'Change username'}
            </DialogTitle>
          </DialogHeader>

          {edit === 'username' ? (
            <UsernameEditForm
              username={username}
              onSuccess={handleUsernameSuccess}
            />
          ) : null}

          {edit === 'password' ? (
            <PasswordEditForm onSuccess={handlePasswordSuccess} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

function UsernameEditForm({
  username,
  onSuccess,
}: {
  username: string
  onSuccess: (username: string) => void
}): React.JSX.Element {
  const [state, formAction, isPending] = useActionState<
    UpdateUsernameState,
    FormData
  >(updateUsername, null)

  useEffect(() => {
    if (state && 'success' in state && state.success) {
      onSuccess(state.username)
    }
  }, [state, onSuccess])

  return (
    <form action={formAction} aria-busy={isPending}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="username">Username</FieldLabel>
          <Input
            id="username"
            name="username"
            defaultValue={username}
            autoComplete="username"
            required
            disabled={isPending}
          />
        </Field>
        {state && 'error' in state && state.error ? (
          <p className="text-sm text-destructive" role="alert">
            {state.error}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <button
            type="submit"
            disabled={isPending}
            className={cn(buttonVariants())}
          >
            {isPending ? (
              <>
                <Spinner />
                Updating…
              </>
            ) : (
              'Update username'
            )}
          </button>
        </DialogFooter>
      </FieldGroup>
    </form>
  )
}

function PasswordEditForm({
  onSuccess,
}: {
  onSuccess: () => void
}): React.JSX.Element {
  const [state, formAction, isPending] = useActionState<
    UpdatePasswordState,
    FormData
  >(updatePassword, null)

  useEffect(() => {
    if (state && 'success' in state && state.success) {
      onSuccess()
    }
  }, [state, onSuccess])

  return (
    <form action={formAction} aria-busy={isPending}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="currentPassword">Current password</FieldLabel>
          <Input
            id="currentPassword"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            disabled={isPending}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="newPassword">New password</FieldLabel>
          <Input
            id="newPassword"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            required
            disabled={isPending}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="confirmPassword">
            Confirm new password
          </FieldLabel>
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            disabled={isPending}
          />
        </Field>
        {state && 'error' in state && state.error ? (
          <p className="text-sm text-destructive" role="alert">
            {state.error}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <button
            type="submit"
            disabled={isPending}
            className={cn(buttonVariants())}
          >
            {isPending ? (
              <>
                <Spinner />
                Updating…
              </>
            ) : (
              'Update password'
            )}
          </button>
        </DialogFooter>
      </FieldGroup>
    </form>
  )
}

/** The logo and the app's version (package.json), as one muted line. */
function AppVersion({ className }: { className?: string }): React.JSX.Element {
  return (
    <p
      className={cn(
        'flex items-center gap-1.5 text-xs text-muted-foreground',
        className
      )}
    >
      {/* Nudged up: the mark is bottom-heavy, so centred it looks low. */}
      <SeaProphetLogo className="h-4 shrink-0 -translate-y-0.5" />
      Version {CONFIG.version}
    </p>
  )
}
