'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useUser } from '@/contexts/UserContext'
import { isDevModeActive } from '@/lib/userSettings'
import { cn } from '@/lib/utils'
import { AccountSettings } from './AccountSettings'
import { AppVersion } from './AppVersion'
import { CameraSettings } from './CameraSettings'
import { GeneralSettings } from './GeneralSettings'
import { SETTINGS_TAB_FOCUS } from './tabFocus'
import { UnitSettings } from './UnitSettings'

type SettingsTab = 'general' | 'account' | 'units' | 'cameras'

const SETTINGS_TABS = [
  { value: 'general', label: 'General' },
  { value: 'account', label: 'Account' },
  { value: 'units', label: 'Units' },
] as const satisfies readonly { value: SettingsTab; label: string }[]

/** Shown only in dev mode: camera health per provider, from polvo. */
const DEV_SETTINGS_TABS = [
  { value: 'cameras', label: 'Cameras' },
] as const satisfies readonly { value: SettingsTab; label: string }[]

export function SettingsForm(): React.JSX.Element {
  const { userData } = useUser()
  const [tab, setTab] = useState<SettingsTab>('general')

  const devModeActive = isDevModeActive(userData)
  const tabs = devModeActive
    ? [...SETTINGS_TABS, ...DEV_SETTINGS_TABS]
    : SETTINGS_TABS
  // Turning dev mode off while on a dev tab lands back on General.
  const activeTab: SettingsTab =
    tab === 'cameras' && !devModeActive ? 'general' : tab

  return (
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
        <TabPanel active={activeTab === 'general'}>
          <GeneralSettings />
        </TabPanel>
        <TabPanel active={activeTab === 'account'}>
          <AccountSettings />
        </TabPanel>
        <TabPanel active={activeTab === 'units'}>
          <UnitSettings />
        </TabPanel>
        {devModeActive ? (
          // Collapsed, because the camera list is far taller than the rest and
          // would leave the other tabs scrolling into empty space.
          <TabPanel active={activeTab === 'cameras'} collapse>
            <CameraSettings active={activeTab === 'cameras'} />
          </TabPanel>
        ) : null}
      </div>
    </div>
  )
}

/**
 * One tab's content. All stay mounted, so their state survives switching tabs,
 * and share one grid cell, so the tallest sets the height for every tab;
 * `collapse` leaves a tab out of that while it's not showing.
 */
function TabPanel({
  active,
  collapse = false,
  children,
}: {
  active: boolean
  collapse?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      inert={!active}
      className={cn(
        'col-start-1 row-start-1',
        !active && (collapse ? 'hidden' : 'pointer-events-none opacity-0')
      )}
    >
      {children}
    </div>
  )
}
