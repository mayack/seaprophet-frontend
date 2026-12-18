// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useImperativeHandle, type Ref } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseMapboxOptions, UseMapboxReturn } from '@/types/map'
import { UserProvider } from '@/contexts/UserContext'
import { useMapbox } from '@/components/maps/useMapbox'
import { normalizeUserSettings } from '@/lib/userSettings'
import { CONFIG } from '@/constants/config'
import { ANSWERED } from './locationConsentFixture'

type LngLat = [number, number]

/** Stands in for a Mapbox map: just what useMapbox and its camera touch. */
const { maps, FakeMap, calls } = vi.hoisted(() => {
  const calls: string[] = []
  const maps: FakeMap[] = []
  type Listener = (event?: object) => void
  class FakeMap {
    listeners: Record<string, Listener[]> = {}
    layers: string[] = []
    sources = new Map<string, LngLat>()
    styleLoaded = true
    removed = false
    center: LngLat
    zoom: number
    touchZoomRotate = { disableRotation: (): void => {} }
    keyboard = { disableRotation: (): void => {} }
    touchPitch = { disable: (): void => {} }
    dragPan = { enable: (): void => {} }
    scrollZoom = {
      setZoomRate: (): void => {},
      setWheelZoomRate: (): void => {},
    }
    constructor(options: { center: LngLat; zoom: number; style: string }) {
      this.center = options.center
      this.zoom = options.zoom
      calls.push(`style ${options.style}`)
      maps.push(this)
    }
    alive(): void {
      if (this.removed) throw new Error('The map was removed')
    }
    on(type: string, listener: Listener): void {
      ;(this.listeners[type] ??= []).push(listener)
    }
    off(type: string, listener: Listener): void {
      this.listeners[type] = (this.listeners[type] ?? []).filter(
        (l) => l !== listener
      )
    }
    fire(type: string, event?: object): void {
      for (const listener of [...(this.listeners[type] ?? [])]) listener(event)
    }
    /** Every camera move lands at once and settles on the next tick. */
    move(kind: string, { center }: { center?: LngLat }): void {
      this.alive()
      calls.push(`${kind} ${center ?? ''}`)
      this.fire('movestart', {})
      if (center) this.center = center
      setTimeout(() => this.fire('moveend'), 0)
    }
    flyTo(o: { center?: LngLat }): void {
      this.move('flyTo', o)
    }
    easeTo(o: { center?: LngLat }): void {
      this.move('easeTo', o)
    }
    jumpTo(o: { center?: LngLat }): void {
      this.move('jumpTo', o)
    }
    /** The user dragging the map somewhere. */
    drag(center: LngLat): void {
      this.fire('movestart', { originalEvent: {} })
      this.center = center
      this.fire('moveend')
    }
    stop(): void {}
    getCenter(): { lng: number; lat: number } {
      this.alive()
      return { lng: this.center[0], lat: this.center[1] }
    }
    getZoom(): number {
      return this.zoom
    }
    getCanvas(): HTMLCanvasElement {
      return document.createElement('canvas')
    }
    isStyleLoaded(): boolean {
      return this.styleLoaded
    }
    setStyle(style: string): void {
      calls.push(`style ${style}`)
      this.layers = []
      this.sources.clear()
      this.images.clear()
    }
    getLayer(id: string): string | undefined {
      this.alive()
      return this.layers.find((layer) => layer === id)
    }
    addLayer({ id }: { id: string }, before?: string): void {
      const at = before ? this.layers.indexOf(before) : -1
      if (at < 0) this.layers.push(id)
      else this.layers.splice(at, 0, id)
    }
    removeLayer(id: string): void {
      this.alive()
      if (id === 'user-location') calls.push('dot removed')
      this.layers = this.layers.filter((layer) => layer !== id)
    }
    getSource(id: string): object | undefined {
      this.alive()
      if (!this.sources.has(id)) return undefined
      return {
        setData: (data: { geometry: { coordinates: LngLat } }): void =>
          void this.sources.set(id, data.geometry.coordinates),
      }
    }
    addSource(
      id: string,
      { data }: { data: { geometry: { coordinates: LngLat } } }
    ): void {
      if (!this.styleLoaded) throw new Error('Style is not done loading')
      this.sources.set(id, data.geometry.coordinates)
    }
    removeSource(id: string): void {
      this.sources.delete(id)
    }
    images = new Set<string>()
    hasImage(id: string): boolean {
      return this.images.has(id)
    }
    addImage(id: string): void {
      this.images.add(id)
    }
    removeImage(id: string): void {
      this.images.delete(id)
    }
    remove(): void {
      calls.push('map removed')
      this.removed = true
    }
    /** Where the blue dot is, if there is one. */
    get dot(): LngLat | undefined {
      return this.sources.get('user-location')
    }
  }
  return { maps, FakeMap, calls }
})

vi.mock('mapbox-gl', () => ({ default: { Map: FakeMap } }))
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: theme }) }))
vi.mock('@/components/maps/mapThemeColors', () => ({
  setMapPinsForceDark: () => {},
}))
vi.mock('@/components/maps/spotClusters', () => ({
  SPOTS_CLUSTERS_LAYER_ID: 'spots-clusters',
  SPOTS_UNCLUSTERED_LAYER_ID: 'spots-unclustered',
  ensureSpotLayers: async (map: InstanceType<typeof FakeMap>) => {
    if (!map.getLayer('spots-clusters')) map.addLayer({ id: 'spots-clusters' })
  },
  attachSpotLayerInteractions: () => {},
  updateSpotLayerData: () => {},
  updateSpotLayerTheme: async () => {},
  resetSpotLayerState: () => {},
  removeSpotLayers: (map: InstanceType<typeof FakeMap>) => {
    map.removeLayer('spots-clusters')
    calls.push('pins removed')
  },
}))
vi.mock('@/api/sargo/actions/user', () => ({ updateUserSettings: vi.fn() }))

let theme = 'light'
let fixes: {
  resolve: (p: { coords: { latitude: number; longitude: number } }) => void
  reject: (e: object) => void
}[] = []
let permission: { state: string; change: () => void } | null = null
let startingPermission = 'prompt'

const HOME: LngLat = [-9.36, 39.37]
const BEACH: LngLat = [-9.4, 38.7]

type Api = Omit<UseMapboxReturn, 'mapRef'>
const view: { current: Api | null } = { current: null }
function Probe({
  handle,
  ...options
}: UseMapboxOptions & { handle: Ref<Api> }): React.JSX.Element {
  const { mapRef, ...api } = useMapbox(options)
  useImperativeHandle(handle, () => api)
  return <div ref={mapRef} />
}

const tick = (ms = 0): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

let rerender: (options: UseMapboxOptions) => void = () => {}
async function show(options: UseMapboxOptions = {}): Promise<void> {
  const settings = normalizeUserSettings(ANSWERED)
  const tree = (o: UseMapboxOptions): React.JSX.Element => (
    <UserProvider initialUserData={{ username: 'ana', email: '', settings }}>
      <Probe handle={view} center={HOME} showUserLocation {...options} {...o} />
    </UserProvider>
  )
  const { rerender: update } = render(tree({}))
  rerender = (o): void => update(tree(o))
  await tick()
}

const map = (): InstanceType<typeof FakeMap> => maps[maps.length - 1]
const load = async (): Promise<void> => {
  act(() => map().fire('load'))
  await tick(100)
}
const locate = async ([lng, lat]: LngLat): Promise<void> => {
  const request = fixes.shift()
  if (!request) throw new Error('Nothing asked for a location')
  act(() => request.resolve({ coords: { latitude: lat, longitude: lng } }))
  await tick()
}
const fail = async (code: number): Promise<void> => {
  act(() => fixes.shift()!.reject({ code, PERMISSION_DENIED: 1 }))
  await tick()
}
const state = (): string | undefined => view.current?.locationState

describe('useMapbox', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    theme = 'light'
    fixes = []
    calls.length = 0
    permission = null
    startingPermission = 'prompt'
    sessionStorage.clear()
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (
          resolve: (typeof fixes)[0]['resolve'],
          reject: (typeof fixes)[0]['reject']
        ) => fixes.push({ resolve, reject }),
      },
    })
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        // One status per page, notifying every listener, like a browser:
        // UserContext and the map each listen.
        query: async () => {
          if (permission) return permission
          const listeners = new Set<() => void>()
          const status = {
            state: startingPermission,
            change: (): void => listeners.forEach((listener) => listener()),
            addEventListener: (_: string, listener: () => void) => {
              listeners.add(listener)
            },
            removeEventListener: (_: string, listener: () => void) => {
              listeners.delete(listener)
            },
          }
          permission = status
          return status
        },
      },
    })
  })

  afterEach(() => {
    cleanup()
    maps.length = 0
    vi.useRealTimers()
  })

  it('flies to the user once located, then follows them', async () => {
    await show()
    await load()
    expect(state()).toBe('loading')

    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)
    expect(map().center).toEqual(BEACH)
    expect(state()).toBe('centered')

    // A poll a few metres away doesn't move the map; one further away does.
    await tick(30_000)
    await locate([-9.4, 38.7001])
    expect(map().center).toEqual(BEACH)
    await tick(30_000)
    await locate([-9.4, 38.75])
    expect(map().center).toEqual([-9.4, 38.75])

    // Dragged away: the dot moves, the map stays.
    act(() => map().drag(HOME))
    expect(state()).toBe('off-center')
    await tick(30_000)
    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)
    expect(map().center).toEqual(HOME)

    act(() => view.current!.recenterToUser())
    expect(map().center).toEqual(BEACH)
    expect(state()).toBe('centered')
  })

  it('shows a remembered location on a linked spot without leaving it', async () => {
    sessionStorage.setItem(
      CONFIG.api.tokens.geolocation.token,
      JSON.stringify({
        latitude: BEACH[1],
        longitude: BEACH[0],
        timestamp: Date.now(),
      })
    )
    await show({ skipInitialFlyTo: true })
    await load()
    expect(map().dot).toEqual(BEACH)
    expect(map().center).toEqual(HOME)
    expect(state()).toBe('off-center')
  })

  it("doesn't fly if the user moved the map while locating", async () => {
    await show()
    await load()
    act(() => map().drag([0, 0]))
    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)
    expect(map().center).toEqual([0, 0])
    expect(state()).toBe('off-center')
  })

  it('leaves a link to a spot where it is', async () => {
    await show({ skipInitialFlyTo: true, skipAutoUserLocation: true })
    await load()
    // Never asks a first-time visitor straight away.
    expect(fixes).toHaveLength(0)
  })

  it('shows a returning user on a linked spot without leaving it', async () => {
    startingPermission = 'granted'
    await show({ skipInitialFlyTo: true, skipAutoUserLocation: true })
    await load()
    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)
    expect(map().center).toEqual(HOME)
    expect(state()).toBe('off-center')
  })

  it('retries a failed location, then gives up until a fix arrives', async () => {
    await show()
    await load()
    for (const delay of [3000, 3000, 3000]) {
      await fail(3)
      expect(state()).toBe('loading')
      await tick(delay)
    }
    expect(view.current!.retryCount).toBe(3)
    await fail(2)
    expect(state()).toBe('error')
    expect(view.current!.retryCount).toBe(0)

    act(() => void view.current!.requestUserLocation())
    await locate(BEACH)
    expect(state()).toBe('centered')
  })

  it('drops the dot when location access is taken away', async () => {
    await show()
    await load()
    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)

    act(() => {
      permission!.state = 'denied'
      permission!.change()
    })
    expect(map().dot).toBeUndefined()
    expect(state()).toBe('permission-denied')

    // Allowed again: finds the user without being asked.
    act(() => {
      permission!.state = 'granted'
      permission!.change()
    })
    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)
  })

  it('drops the dot when a background refresh is denied', async () => {
    // Safari: its Permissions API never reports the denial, so the refresh's
    // own PERMISSION_DENIED is the only signal. It used to just stop polling,
    // leaving the dot and a blue button.
    await show()
    await load()
    await locate(BEACH)
    expect(state()).toBe('centered')

    await tick(30_000)
    await fail(1)
    expect(map().dot).toBeUndefined()
    expect(state()).toBe('permission-denied')
  })

  it('stops waiting for a late fix when access stays denied', async () => {
    // Chrome on macOS can report a denial and then deliver the fix anyway, so
    // with the site allowed a denial is first waited out. When no fix comes
    // (the OS or an extension blocks it) the denial stands instead of
    // spinning on as timeouts.
    startingPermission = 'granted'
    await show()
    await load()
    await locate(BEACH)

    await tick(30_000)
    await fail(1)
    expect(map().dot).toEqual(BEACH)
    await tick(12_000)
    expect(map().dot).toBeUndefined()
    expect(state()).toBe('permission-denied')
  })

  it('removes the dot when tracking is turned off, and locates when on', async () => {
    await show()
    await load()
    await locate(BEACH)
    act(() => rerender({ showUserLocation: false }))
    await tick()
    expect(map().dot).toBeUndefined()
    expect(state()).toBe('idle')

    act(() => rerender({ showUserLocation: true }))
    await tick()
    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)
  })

  it('locates when location is turned on while the map loads', async () => {
    await show({ showUserLocation: false })
    act(() => rerender({ showUserLocation: true }))
    await tick()
    await load()
    await locate(BEACH)
    expect(map().dot).toEqual(BEACH)
    expect(map().center).toEqual(BEACH)
    expect(state()).toBe('centered')
  })

  it("doesn't ask when location is turned off while the map loads", async () => {
    await show()
    act(() => rerender({ showUserLocation: false }))
    await tick()
    await load()
    await tick(1000)
    expect(fixes).toHaveLength(0)
    expect(state()).toBe('idle')
  })

  it('asks once when location is turned on just as the map loads', async () => {
    await show({ showUserLocation: false })
    act(() => map().fire('load'))
    act(() => rerender({ showUserLocation: true }))
    await tick(100)
    await locate(BEACH)
    await tick(5000)
    expect(fixes).toHaveLength(0)
    expect(map().dot).toEqual(BEACH)
  })

  it('puts the pins and the dot back, dot beneath, after a theme change', async () => {
    await show()
    await load()
    await locate(BEACH)
    act(() => view.current!.updateSpotLayers([]))
    act(() => view.current!.updateSpotLayers([{ id: 1 } as never]))
    await tick()
    expect(map().layers).toEqual(['user-location', 'spots-clusters'])

    theme = 'dark'
    act(() => rerender({}))
    expect(calls.at(-1)).toMatch(/^style /)
    expect(map().layers).toEqual([])
    act(() => map().fire('style.load'))
    await tick()
    expect(map().layers).toEqual(['user-location', 'spots-clusters'])
    expect(map().dot).toEqual(BEACH)
  })

  it('places a dot that waits for the style at the newest location', async () => {
    await show()
    await load()
    map().styleLoaded = false
    await locate(HOME)
    await tick(400)
    map().styleLoaded = true
    act(() => void view.current!.requestUserLocation())
    await locate(BEACH)
    // The first location's retry doesn't move the dot back.
    await tick(1000)
    expect(map().dot).toEqual(BEACH)
  })

  it('places a dot that waits for the style once it has loaded', async () => {
    await show()
    await load()
    map().styleLoaded = false
    await locate(BEACH)
    expect(map().dot).toBeUndefined()
    map().styleLoaded = true
    await tick(500)
    expect(map().dot).toEqual(BEACH)
  })

  it('shows spots sent before the map had loaded', async () => {
    await show()
    act(() => view.current!.updateSpotLayers([{ id: 1 } as never]))
    await tick()
    expect(map().layers).toEqual([])
    await load()
    expect(map().layers).toEqual(['spots-clusters'])
  })

  it('takes its layers off before removing the map', async () => {
    await show()
    await load()
    await locate(BEACH)
    act(() => view.current!.updateSpotLayers([{ id: 1 } as never]))
    await tick()
    calls.length = 0
    cleanup()
    expect(calls).toEqual(['pins removed', 'dot removed', 'map removed'])
    expect(map().layers).toEqual([])

    // Nothing left running touches the removed map.
    await tick(60_000)
  })
})
