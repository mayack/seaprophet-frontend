// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type mapboxgl from 'mapbox-gl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateUserSettings } from '@/api/sargo/actions/user'
import { useHomeSpotEditing } from '@/components/maps/useHomeSpotEditing'
import { HomeSpotProvider, useHomeSpot } from '@/contexts/HomeSpotContext'
import { SpotPanelProvider, useSpotPanel } from '@/contexts/SpotPanelContext'
import { UserProvider, useUser } from '@/contexts/UserContext'
import { getHomeSpot } from '@/lib/homeSpot'
import { normalizeUserSettings } from '@/lib/userSettings'

const marker = vi.hoisted(() => ({
  editPositionRef: { current: { lng: -9.5, lat: 38.8 } },
}))
vi.mock('mapbox-gl', () => ({ default: {} }))
vi.mock('@/components/maps/useHomeSpotMarker', () => ({
  useHomeSpotMarker: () => ({ ...marker, overlay: null }),
}))
vi.mock('@/lib/reverseGeocode', () => ({
  reverseGeocode: vi.fn(async () => 'Cabo'),
}))
vi.mock('@/api/sargo/actions/user', () => ({ updateUserSettings: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const flyTo = vi.fn()
const setLayoutProperty = vi.fn()
const map = {
  flyTo,
  setLayoutProperty,
  getLayer: () => true,
  getZoom: () => 9,
} as unknown as mapboxgl.Map

const PINS: never[] = []
const settings = normalizeUserSettings({
  homeSpot: { longitude: -9, latitude: 39, name: 'Casa' },
})

function start() {
  return renderHook(
    () => {
      const homeSpot = getHomeSpot(useUser().userData.settings)
      return {
        homeSpot,
        editing: useHomeSpotEditing({
          map,
          isLoaded: true,
          homeSpot,
          visibleSpots: PINS,
        }),
        mode: useHomeSpot(),
        panel: useSpotPanel(),
      }
    },
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <UserProvider
          initialUserData={{ username: 'ana', email: '', settings }}
        >
          <HomeSpotProvider>
            <SpotPanelProvider>{children}</SpotPanelProvider>
          </HomeSpotProvider>
        </UserProvider>
      ),
    }
  ).result
}

/** What the map's pins and location dot were last set to. */
const lastVisibility = (): unknown[] => [
  ...new Set(setLayoutProperty.mock.calls.slice(-3).map((call) => call[2])),
]

describe('useHomeSpotEditing', () => {
  beforeEach(() => {
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {})
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('clears the map and frames the home spot, then puts it back', () => {
    const view = start()
    act(() =>
      view.current.panel.setActiveSpot({
        id: 7,
        lng: 0,
        lat: 0,
        name: 'Guincho',
      })
    )
    expect(flyTo).not.toHaveBeenCalled()

    act(() => view.current.mode.beginEdit())
    expect(view.current.panel.activeSpot).toBeNull()
    expect(flyTo).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ center: [-9, 39], zoom: 12 })
    )
    expect(lastVisibility()).toEqual(['none'])

    act(() => view.current.mode.cancelEdit())
    expect(lastVisibility()).toEqual(['visible'])
    expect(updateUserSettings).not.toHaveBeenCalled()
  })

  it('moves the home spot and leaves before the save is done', async () => {
    let finishSave = (): void => {}
    vi.mocked(updateUserSettings).mockImplementation(
      (patch) =>
        new Promise((resolve) => {
          finishSave = (): void =>
            resolve({ success: true, settings: normalizeUserSettings(patch) })
        })
    )
    const view = start()
    act(() => view.current.mode.beginEdit())
    await act(async () => void view.current.editing.saveHomeSpot())

    const moved = { longitude: -9.5, latitude: 38.8, name: 'Cabo' }
    expect(updateUserSettings).toHaveBeenCalledExactlyOnceWith({
      homeSpot: moved,
    })
    expect(view.current.homeSpot).toMatchObject(moved)
    expect(view.current.mode.isEditing).toBe(false)
    expect(view.current.editing.isSaving).toBe(true)

    // A second save waits for the first.
    await act(async () => void view.current.editing.saveHomeSpot())
    expect(updateUserSettings).toHaveBeenCalledOnce()

    await act(async () => finishSave())
    expect(view.current.editing.isSaving).toBe(false)
  })

  it('puts the home spot back when the save fails', async () => {
    vi.mocked(updateUserSettings).mockResolvedValue({
      success: false,
      error: 'No connection',
    })
    const view = start()
    act(() => view.current.mode.beginEdit())
    await act(() => view.current.editing.saveHomeSpot())
    expect(view.current.homeSpot).toMatchObject({ name: 'Casa', latitude: 39 })
  })
})
