// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebcamConfig } from '@/api/sargo/interfaces/webcam'
import { WebcamViewer } from '@/components/webcam/WebcamViewer'
import { fetchWebcamUrl } from '@/lib/appApi'

interface HlsError {
  response?: { code: number }
  url?: string
  type?: string
  details?: string
}

/** Stands in for hls.js: keeps every player made, and what it was told. */
const { players, FakeHls } = vi.hoisted(() => {
  const players: InstanceType<typeof FakeHls>[] = []
  class FakeHls {
    static supported = true
    static isSupported = (): boolean => FakeHls.supported
    static Events = { MANIFEST_PARSED: 'manifest', ERROR: 'error' }
    static ErrorTypes = { NETWORK_ERROR: 'networkError' }
    /** The stream's qualities: none until its playlist has loaded. */
    levels: object[] = []
    listeners: Record<string, (event: string, data?: object) => void> = {}
    loadSource = vi.fn()
    attachMedia = vi.fn()
    startLoad = vi.fn()
    destroy = vi.fn()
    constructor(
      public config: {
        xhrSetup: (xhr: { open: typeof vi.fn }, url: string) => void
      }
    ) {
      players.push(this)
    }
    on(event: string, listener: (event: string, data?: object) => void): void {
      this.listeners[event] = listener
    }
  }
  return { players, FakeHls }
})
vi.mock('hls.js', () => ({ default: FakeHls }))
vi.mock('@/lib/appApi', () => ({ fetchWebcamUrl: vi.fn() }))

const play = vi.fn<() => Promise<void>>()

const DIRECT: WebcamConfig = { url: 'https://cdn.example.com/cam.m3u8' }
const SURFTOTAL: WebcamConfig = { website_url: 'https://surftotal.com/cam' }
const camaramar = (id: number): WebcamConfig => ({
  website_url: `https://camaramar.com/${id}`,
})

const tick = (ms = 0): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

const show = async (
  configs: WebcamConfig[],
  props: { tile?: boolean } = {}
): Promise<void> => {
  render(<WebcamViewer configs={configs} {...props} />)
  await tick(20)
}

const video = (): HTMLVideoElement => document.querySelector('video')!
const player = (): InstanceType<typeof FakeHls> => players[players.length - 1]

const fire = async (event: string): Promise<void> => {
  act(() => void video().dispatchEvent(new Event(event)))
  await tick()
}
const startPlaying = async (): Promise<void> => {
  player().levels = [{}]
  act(() => player().listeners.manifest('manifest'))
  await tick()
  await fire('playing')
}
const fail = async (error: HlsError): Promise<void> => {
  act(() =>
    player().listeners.error('error', {
      fatal: true,
      type: 'networkError',
      details: 'fragLoadError',
      ...error,
    })
  )
  await tick()
}
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }))
  await tick(20)
}

/** The address the player really requests when it wants `url`. */
const requested = (url: string): string => {
  const open = vi.fn()
  player().config.xhrSetup({ open } as never, url)
  return open.mock.calls[0][1] as string
}

/** Answer polvo's lookups in order; the last answer repeats. */
const answer = (...urls: (string | Error)[]): void => {
  for (const url of urls) {
    vi.mocked(fetchWebcamUrl).mockImplementationOnce(async () => {
      if (url instanceof Error) throw url
      return { data: { m3u8Url: url }, error: null } as never
    })
  }
}
const lookedUp = (): string[] =>
  vi.mocked(fetchWebcamUrl).mock.calls.map(([{ websiteUrl }]) => websiteUrl)

describe('WebcamViewer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakeHls.supported = true
    play.mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play)
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    cleanup()
    players.length = 0
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.mocked(fetchWebcamUrl).mockReset()
    play.mockReset()
  })

  it('pauses after five idle minutes and resumes when asked', async () => {
    await show([DIRECT])
    await startPlaying()

    await tick(4 * 60_000)
    fireEvent.mouseMove(window)
    await tick(4 * 60_000)
    expect(screen.queryByText('Still watching?')).toBeNull()

    await tick(60_000)
    expect(screen.getByText('Still watching?')).toBeTruthy()
    expect(player().destroy).toHaveBeenCalledOnce()

    await press('Continue')
    expect(players).toHaveLength(2)
    expect(screen.queryByText('Still watching?')).toBeNull()
  })

  it('says why a camera failed, and tries again', async () => {
    await show([DIRECT])
    await fail({ response: { code: 404 } })
    expect(screen.getByText('Camera is offline')).toBeTruthy()

    await press('Retry')
    await startPlaying()
    expect(screen.queryByText('Camera is offline')).toBeNull()
  })

  it('reloads a stream that drops while playing, once', async () => {
    await show([DIRECT])
    await startPlaying()
    await fail({})
    expect(player().loadSource).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()

    await fail({})
    expect(player().loadSource).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Stream error')).toBeTruthy()
  })

  it('keeps an expiring token fresh without reloading', async () => {
    const url = (token: string): string =>
      `https://stream.surftotal.com/cam.m3u8?token=${token}`
    answer(url('one'), url('two'), url('three'))
    await show([SURFTOTAL])
    await startPlaying()
    expect(requested(url('one'))).toBe(url('one'))

    await tick(2 * 60_000)
    expect(requested(url('one'))).toBe(url('two'))

    // Refused anyway: get another, and carry on.
    await fail({ response: { code: 401 }, url: url('two') })
    expect(requested(url('one'))).toBe(url('three'))
    expect(player().startLoad).toHaveBeenCalledOnce()
    expect(players).toHaveLength(1)

    cleanup()
    await tick(10 * 60_000)
    expect(fetchWebcamUrl).toHaveBeenCalledTimes(3)
  })

  it('loads a new link when the first one is refused, once', async () => {
    const url = (token: string): string =>
      `https://stream.surftotal.com/cam.m3u8?token=${token}`
    const refused = { response: { code: 401 }, details: 'manifestLoadError' }
    answer(url('one'), url('two'))
    await show([SURFTOTAL])
    await fail({ ...refused, url: url('one') })
    expect(player().loadSource).toHaveBeenLastCalledWith(url('two'))
    expect(player().startLoad).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()

    // Refused again: say so, and stop asking.
    await fail({ ...refused, url: url('two') })
    expect(screen.getByText('Failed to load stream')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
    await tick(10 * 60_000)
    expect(fetchWebcamUrl).toHaveBeenCalledTimes(2)
  })

  it('stops renewing the token once the camera has failed', async () => {
    const url = 'https://stream.surftotal.com/cam.m3u8?token=one'
    answer(url, url)
    await show([SURFTOTAL])
    await fail({ response: { code: 404 } })
    expect(screen.getByText('Camera is offline')).toBeTruthy()
    await tick(10 * 60_000)
    expect(fetchWebcamUrl).toHaveBeenCalledOnce()

    // Trying again starts renewing again.
    await press('Retry')
    await startPlaying()
    answer(url)
    await tick(2 * 60_000)
    expect(fetchWebcamUrl).toHaveBeenCalledTimes(3)
  })

  it('sends a camera that needs a referer through the proxy, once', async () => {
    await show([{ ...DIRECT, referer: 'https://ref.example.com/' }])
    const proxied = requested('https://cdn.example.com/1.ts')
    expect(proxied).toBe(
      '/api/proxy?url=https%3A%2F%2Fcdn.example.com%2F1.ts&referer=https%3A%2F%2Fref.example.com%2F'
    )
    expect(requested(proxied)).toBe(proxied)
  })

  it('asks for a tap when the browser blocks autoplay', async () => {
    play.mockRejectedValueOnce(
      Object.assign(new Error('blocked'), { name: 'NotAllowedError' })
    )
    await show([DIRECT])
    act(() => player().listeners.manifest('manifest'))
    await tick()

    await press('Play')
    await fire('playing')
    expect(play).toHaveBeenCalledTimes(2)
    expect(players).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull()
  })

  it('says a camera is slow only once it is, per camera', async () => {
    const slow = 'This camera takes longer to load'
    vi.mocked(fetchWebcamUrl).mockReturnValue(new Promise(() => {}))
    await show([camaramar(1), camaramar(2)])
    expect(screen.queryByText(slow)).toBeNull()
    await tick(5900)
    expect(screen.queryByText(slow)).toBeNull()
    await tick(100)
    expect(screen.getByText(slow)).toBeTruthy()

    await press('CAM 2')
    expect(screen.queryByText(slow)).toBeNull()
  })

  it('looks up the other cameras once the first plays', async () => {
    const stream = 'https://relay.example.com/a.m3u8'
    answer(stream, new Error('offline'), stream, stream, stream)
    await show([camaramar(1), camaramar(2), DIRECT, SURFTOTAL, camaramar(3)])
    expect(lookedUp()).toEqual(['https://camaramar.com/1'])

    // Not the direct one, nor the one whose token would age unwatched.
    await startPlaying()
    expect(lookedUp().slice(1)).toEqual([
      'https://camaramar.com/2',
      'https://camaramar.com/3',
    ])

    // Playing again retries only the one that failed.
    await fail({ type: 'mediaError' })
    await press('Retry')
    await startPlaying()
    expect(lookedUp().slice(3)).toEqual([
      'https://camaramar.com/1',
      'https://camaramar.com/2',
    ])
  })

  it('looks up multiview tiles one at a time', async () => {
    let finish = (): void => {}
    vi.mocked(fetchWebcamUrl).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = (): void => resolve({ data: null, error: 'x' } as never)
        })
    )
    answer('https://relay.example.com/b.m3u8')
    await show([camaramar(1)], { tile: true })
    await show([camaramar(2)], { tile: true })
    expect(lookedUp()).toEqual(['https://camaramar.com/1'])

    await act(async () => finish())
    expect(lookedUp()).toHaveLength(2)
  })

  it('rebuilds the stream after leaving fullscreen on an iPhone', async () => {
    FakeHls.supported = false
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
    await show([DIRECT])
    expect(video().src).toBe(DIRECT.url)
    await fire('loadedmetadata')
    await fire('playing')

    await fire('webkitbeginfullscreen')
    await fire('webkitendfullscreen')
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toBeTruthy()
    await tick(300)
    expect(screen.queryByRole('button', { name: 'Fullscreen' })).toBeNull()
    await fire('loadedmetadata')
    expect(play).toHaveBeenCalledTimes(2)
  })
})
