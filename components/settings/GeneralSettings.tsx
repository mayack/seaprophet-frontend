'use client'

import Image, { type StaticImageData } from 'next/image'
import { useTheme } from 'next-themes'
import { Monitor, Moon, Sun } from 'lucide-react'
import thumbMinimalLight from '@/app/thumbnail-minimal-light.webp'
import thumbMinimalDark from '@/app/thumbnail-minimal-dark.webp'
import thumbSatelliteLight from '@/app/thumbnail-satellite-light.webp'
import thumbSatelliteDark from '@/app/thumbnail-satellite-dark.webp'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { CONFIG } from '@/constants/config'
import { useHomeSpot } from '@/contexts/HomeSpotContext'
import { useUser } from '@/contexts/UserContext'
import { useIsAppleMobile } from '@/hooks/useDriveTime'
import { useSaveSettings } from '@/hooks/useSaveSettings'
import { getHomeSpot } from '@/lib/homeSpot'
import {
  hasDevModeAccess,
  locationConsentAnswer,
  normalizeUserSettings,
} from '@/lib/userSettings'
import { cn } from '@/lib/utils'
import type { DirectionsApp } from '@/api/sargo/interfaces/user'
import type { MapStyleMode } from '@/types/map'
import { AppVersion } from './AppVersion'
import { SETTINGS_TAB_FOCUS } from './tabFocus'

const DIRECTIONS_OPTIONS = [
  { value: 'apple', label: 'Apple Maps' },
  { value: 'google', label: 'Google Maps' },
] as const satisfies readonly { value: DirectionsApp; label: string }[]

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const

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
  thumbLight: StaticImageData
  thumbDark: StaticImageData
}[]

export function GeneralSettings(): React.JSX.Element {
  const { userData } = useUser()
  const { beginEdit } = useHomeSpot()
  // Read without waiting for a mount: the dialog never renders on the server.
  const { theme, setTheme } = useTheme()
  const { save, isSaving } = useSaveSettings()
  const settings = normalizeUserSettings(userData.settings)
  const homeSpot = getHomeSpot(userData.settings)
  const devModeAccess = hasDevModeAccess(userData)
  // Only iPhone and iPad get a choice: elsewhere directions open Google Maps.
  const appleMobile = useIsAppleMobile()
  const directionsApp = settings.directionsApp ?? 'apple'

  const handleMapStyleChange = (mode: MapStyleMode): void => {
    if (settings.mapStyleMode === mode) return
    void save({ mapStyleMode: mode }, { success: 'Map style updated' })
  }

  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Map style</FieldLabel>
        <div className="flex gap-3">
          <TooltipProvider>
            {MAP_STYLE_OPTIONS.map(
              ({ value, label, thumbLight, thumbDark }) => {
                const selected = settings.mapStyleMode === value
                return (
                  <Tooltip key={value}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          aria-pressed={selected}
                          aria-label={label}
                          disabled={isSaving('mapStyleMode')}
                          onClick={() => handleMapStyleChange(value)}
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
                    <TooltipContent sideOffset={12}>{label}</TooltipContent>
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
                  <TooltipContent sideOffset={12}>{label}</TooltipContent>
                </Tooltip>
              ))}
            </TooltipProvider>
          </TabsList>
        </Tabs>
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
        <FieldLabel htmlFor="location-tracking">Location tracking</FieldLabel>
        <Switch
          id="location-tracking"
          checked={settings.locationTrackingEnabled}
          disabled={isSaving('locationTrackingEnabled')}
          onCheckedChange={(enabled) =>
            void save(
              // Turning it on here is an answer to the location dialog too,
              // so it isn't asked again.
              enabled
                ? {
                    locationTrackingEnabled: true,
                    locationConsent: locationConsentAnswer('allowed'),
                  }
                : { locationTrackingEnabled: false },
              {
                success: enabled
                  ? 'Location tracking on'
                  : 'Location tracking off',
              }
            )
          }
        />
      </Field>

      {appleMobile && (
        <>
          <FieldSeparator />
          <Field orientation="horizontal">
            <FieldLabel>Directions</FieldLabel>
            <div className="flex flex-col items-end gap-2">
              <Tabs
                value={directionsApp}
                onValueChange={(value) => {
                  if (value === directionsApp) return
                  void save(
                    { directionsApp: value as DirectionsApp },
                    { success: 'Directions app updated' }
                  )
                }}
              >
                <TabsList>
                  {DIRECTIONS_OPTIONS.map(({ value, label }) => (
                    <TabsTrigger
                      key={value}
                      value={value}
                      disabled={isSaving('directionsApp')}
                      className={SETTINGS_TAB_FOCUS}
                    >
                      {label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              {directionsApp === 'google' && (
                <FieldDescription className="text-right">
                  Needs the Google Maps app installed.
                </FieldDescription>
              )}
            </div>
          </Field>
        </>
      )}

      {/* Only users with dev mode access see the toggle. */}
      {devModeAccess && (
        <>
          <FieldSeparator />
          <Field orientation="horizontal">
            <FieldLabel htmlFor="dev-mode">Dev mode</FieldLabel>
            <Switch
              id="dev-mode"
              checked={settings.camObserverEnabled}
              disabled={isSaving('camObserverEnabled')}
              onCheckedChange={(enabled) => {
                void save(
                  { camObserverEnabled: enabled },
                  {
                    success: enabled ? 'Dev mode enabled' : 'Dev mode disabled',
                  }
                )
              }}
            />
          </Field>
        </>
      )}

      {/* Phones: the sidebar is a tab strip, so it goes here. */}
      <AppVersion className="justify-center pt-4 sm:hidden" />
    </FieldGroup>
  )
}
