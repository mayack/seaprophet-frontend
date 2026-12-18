'use client'

import {
  ALargeSmall,
  Lock,
  MapPinOff,
  TextAlignStart,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { detectBrowser, type BrowserKind } from '@/lib/browserKind'
import { cn } from '@/lib/utils'
import { LocateOff } from '@/components/maps/icons'

function noopSubscribe(): () => void {
  return () => {}
}

function useBrowserKind(): BrowserKind {
  return useSyncExternalStore(
    noopSubscribe,
    () => detectBrowser(navigator.userAgent, navigator.maxTouchPoints),
    () => 'other'
  )
}

function useHost(): string {
  return useSyncExternalStore(
    noopSubscribe,
    () => window.location.host,
    () => ''
  )
}

/** Where the control the steps start from sits in the browser's address bar. */
const ADDRESS_BAR: Partial<
  Record<BrowserKind, { icon: LucideIcon; side: 'left' | 'right' }>
> = {
  chrome: { icon: SlidersHorizontal, side: 'left' },
  edge: { icon: Lock, side: 'left' },
  firefox: { icon: MapPinOff, side: 'left' },
  'safari-ios': { icon: TextAlignStart, side: 'left' },
  'safari-ios-legacy': { icon: ALargeSmall, side: 'left' },
  'chrome-android': { icon: SlidersHorizontal, side: 'left' },
}

/**
 * Explains how to unblock location in the browser the user is on. Opened from
 * the map's locate button and the spot's directions button when the browser
 * blocks location: the site can't ask again, so only the user can undo it.
 */
export function LocationBlockedDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const detected = useBrowserKind()
  // DEBUG (temporary): in `next dev`, tabs above the steps preview every browser.
  const [preview, setPreview] = useState<BrowserKind | null>(null)
  const kind = preview ?? detected
  const host = useHost()
  const bar = ADDRESS_BAR[kind]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LocateOff className="size-4 shrink-0" />
            Location is blocked
          </DialogTitle>
          <DialogDescription>
            Your browser is blocking SeaProphet from using your location. To
            allow it:
          </DialogDescription>
        </DialogHeader>
        {process.env.NODE_ENV === 'development' && (
          <BrowserPreviewTabs
            value={kind}
            detected={detected}
            onChange={setPreview}
          />
        )}
        {bar && (
          <AddressBarSketch icon={bar.icon} side={bar.side} host={host} />
        )}
        <Steps kind={kind} />
        <DialogFooter>
          <DialogClose render={<Button />}>Got it</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * A drawn address bar with the control to press ringed. Drawn rather than a
 * screenshot so it doesn't go stale with browser updates, themes or languages.
 */
function AddressBarSketch({
  icon: Icon,
  side,
  host,
}: {
  icon: LucideIcon
  side: 'left' | 'right'
  host: string
}): React.JSX.Element {
  const target = (
    <span className="relative flex size-6 shrink-0 items-center justify-center rounded-full bg-background ring-2 ring-blue-500">
      <Icon className="size-3.5" />
    </span>
  )
  return (
    <div
      aria-hidden
      className="flex h-9 items-center gap-2 rounded-full bg-muted px-1.5 text-sm text-muted-foreground"
    >
      {side === 'left' ? target : <span className="size-6 shrink-0" />}
      <span className={cn('flex-1 truncate', side === 'right' && 'pl-1')}>
        {host || 'seaprophet.com'}
      </span>
      {side === 'right' && target}
    </div>
  )
}

function Steps({ kind }: { kind: BrowserKind }): React.JSX.Element {
  switch (kind) {
    case 'chrome':
      return (
        <StepList
          steps={[
            <>
              Click the site settings icon at the left end of the address bar.
            </>,
            <>
              Turn <b>Location</b> on, or click <b>Reset permission</b>, then
              reload the page.
            </>,
          ]}
          more={
            <>
              A crossed-out location icon at the right end of the address bar
              opens the same choice: pick <b>Always allow</b>.{' '}
              <DesktopSystemHint />
            </>
          }
        />
      )
    case 'edge':
      return (
        <StepList
          steps={[
            <>Click the lock icon at the left end of the address bar.</>,
            <>
              Choose <b>Permissions for this site</b> and set <b>Location</b> to{' '}
              <b>Allow</b>.
            </>,
            <>Reload the page.</>,
          ]}
          more={<DesktopSystemHint />}
        />
      )
    case 'firefox':
      return (
        <StepList
          steps={[
            <>
              Click the crossed-out location icon at the left end of the address
              bar.
            </>,
            <>
              Clear the <b>Blocked</b> location permission with its <b>×</b>.
            </>,
            <>Reload the page and allow location when asked.</>,
          ]}
          more={
            <>
              Not listed there? Open Firefox <b>Settings</b> →{' '}
              <b>Privacy &amp; Security</b> → <b>Permissions</b> →{' '}
              <b>Location</b> and remove this site. <DesktopSystemHint />
            </>
          }
        />
      )
    case 'safari-mac':
      return (
        <StepList
          steps={[
            <>
              In the menu bar, choose <b>Safari</b> → <b>Settings</b>, then open
              the <b>Websites</b> tab.
            </>,
            <>
              Choose <b>Location</b> and set this site to <b>Allow</b>.
            </>,
            <>Reload the page.</>,
          ]}
          more={<DesktopSystemHint />}
        />
      )
    case 'safari-ios':
      return (
        <StepList
          steps={[
            <>
              Tap the page menu button at the left of the address bar, then{' '}
              <b>More</b> → <b>Website Settings</b>.
            </>,
            <>
              Set <b>Location</b> to <b>Allow</b>, then reload the page.
            </>,
          ]}
          more={<IOSSafariSystemHint />}
        />
      )
    case 'safari-ios-legacy':
      return (
        <StepList
          steps={[
            <>
              Tap <b>aA</b> at the left of the address bar, then{' '}
              <b>Website Settings</b>.
            </>,
            <>
              Set <b>Location</b> to <b>Allow</b>, then reload the page.
            </>,
          ]}
          more={<IOSSafariSystemHint />}
        />
      )
    case 'ios-other':
      return (
        <StepList
          steps={[
            <>
              Open iPhone <b>Settings</b> → <b>Apps</b> and choose the browser
              you&apos;re using.
            </>,
            <>
              Set <b>Location</b> to <b>While Using the App</b>.
            </>,
            <>Come back and reload the page.</>,
          ]}
          more={
            <>
              Also check that <b>Location Services</b> is on, under{' '}
              <b>Privacy &amp; Security</b>.
            </>
          }
        />
      )
    case 'chrome-android':
      return (
        <StepList
          steps={[
            <>Tap the site settings icon at the left end of the address bar.</>,
            <>
              Tap <b>Permissions</b> and turn <b>Location</b> on.
            </>,
            <>Reload the page.</>,
          ]}
          more={
            <>
              Still blocked? In Android <b>Settings</b> → <b>Location</b>, make
              sure location is on and Chrome is allowed to use it.
            </>
          }
        />
      )
    case 'other':
      return (
        <StepList
          steps={[
            <>
              Open your browser&apos;s settings for this site and set{' '}
              <b>Location</b> to <b>Allow</b>.
            </>,
            <>Reload the page.</>,
          ]}
          more={
            <>
              Still blocked? Check that location is turned on for your browser
              in your device&apos;s settings.
            </>
          }
        />
      )
  }
}

function DesktopSystemHint(): React.JSX.Element {
  return (
    <>
      Still blocked? Your computer may be blocking the browser: on a Mac, check{' '}
      <b>System Settings</b> → <b>Privacy &amp; Security</b> →{' '}
      <b>Location Services</b>; on Windows, <b>Settings</b> →{' '}
      <b>Privacy &amp; security</b> → <b>Location</b>. A VPN or privacy
      extension can also block location.
    </>
  )
}

function IOSSafariSystemHint(): React.JSX.Element {
  return (
    <>
      Already set to Allow? In iPhone <b>Settings</b> →{' '}
      <b>Privacy &amp; Security</b> → <b>Location Services</b>, make sure
      it&apos;s on, then set <b>Safari Websites</b> to{' '}
      <b>While Using the App</b>.
    </>
  )
}

function StepList({
  steps,
  more,
}: {
  steps: React.ReactNode[]
  more?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="space-y-3 text-sm">
      <ol className="list-decimal space-y-1.5 pl-5 marker:text-muted-foreground [&_b]:font-medium">
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
      {more && (
        <p className="text-xs text-muted-foreground [&_b]:font-medium">
          {more}
        </p>
      )}
    </div>
  )
}

// DEBUG (temporary): delete with the tabs above once the copy is checked.
const PREVIEW_KINDS: Array<[BrowserKind, string]> = [
  ['chrome', 'Chrome'],
  ['edge', 'Edge'],
  ['firefox', 'Firefox'],
  ['safari-mac', 'Safari Mac'],
  ['safari-ios', 'Safari iOS 26'],
  ['safari-ios-legacy', 'Safari iOS 18'],
  ['ios-other', 'iOS other'],
  ['chrome-android', 'Android'],
  ['other', 'Other'],
]

function BrowserPreviewTabs({
  value,
  detected,
  onChange,
}: {
  value: BrowserKind
  detected: BrowserKind
  onChange: (kind: BrowserKind) => void
}): React.JSX.Element {
  return (
    <div
      role="tablist"
      className="grid grid-cols-3 gap-1 rounded-md border border-dashed border-amber-500/60 bg-muted p-1"
    >
      {PREVIEW_KINDS.map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          role="tab"
          aria-selected={kind === value}
          onClick={() => onChange(kind)}
          className={cn(
            'truncate rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground',
            kind === value && 'bg-background text-foreground shadow-sm'
          )}
        >
          {label}
          {kind === detected && ' •'}
        </button>
      ))}
    </div>
  )
}
