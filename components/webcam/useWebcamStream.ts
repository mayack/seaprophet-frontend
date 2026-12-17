'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { WebcamConfig } from '@/api/sargo/interfaces/webcam'
import { CONFIG } from '@/constants/config'
import { attachPlayer } from './attachPlayer'
import { createStreamToken } from './streamToken'
import {
  resolveStreamUrl,
  resolveTileStreamUrl,
  type ResolvedStream,
} from './streamUrl'
import { freezeFrame } from './videoFrame'

const AFK_TIMEOUT_MS = CONFIG.webcam.afk_timer

interface UseWebcamStreamOptions {
  config: WebcamConfig
  /** One of several viewers playing at once: see WebcamViewer. */
  tile: boolean
  /** Bump to resume if it paused on "Still watching?". */
  resumeSignal: number
  /** Runs each time a stream starts playing. */
  onPlaying: (isAway: () => boolean) => void
}

interface UseWebcamStreamReturn {
  videoRef: React.RefObject<HTMLVideoElement | null>
  /** Shows the frozen frame while `needsTap`. */
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  isLoading: boolean
  error: string | null
  /**
   * Autoplay was blocked (iOS Low Power Mode / Android Data Saver reject even
   * muted autoplay). The stream is loaded and ready — it just needs a user
   * gesture, so this is NOT an error: retrying the whole init is wasteful and
   * only "works" because the tap is the gesture.
   */
  needsTap: boolean
  /** Paused after too long without any interaction. */
  isAfk: boolean
  /** Load the stream from scratch. */
  restart: () => void
  /** Play from inside the tap that `needsTap` waits for. */
  tapToPlay: () => void
  /** Resume after `isAfk`. */
  keepWatching: () => void
}

/** Plays one webcam in a <video>, from resolving its URL to pausing when idle. */
export function useWebcamStream({
  config,
  tile,
  resumeSignal,
  onPlaying,
}: UseWebcamStreamOptions): UseWebcamStreamReturn {
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [needsTap, setNeedsTap] = useState(false)
  const [isAfk, setIsAfk] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const afkTimerRef = useRef<ReturnType<typeof setTimeout>>(null)
  const streamIdRef = useRef(0)
  // Detaches everything the CURRENT stream attached (player, listeners, timers).
  const teardownRef = useRef<(() => void) | null>(null)
  // Mirror `isAfk` into a ref so callbacks captured by a running stream (e.g.
  // `isStale`) always see the latest value.
  const isAfkRef = useRef(isAfk)
  useEffect(() => {
    isAfkRef.current = isAfk
  }, [isAfk])

  const clearAfkTimer = useCallback((): void => {
    if (afkTimerRef.current) {
      clearTimeout(afkTimerRef.current)
      afkTimerRef.current = null
    }
  }, [])

  const cleanupStream = useCallback((): void => {
    clearAfkTimer()

    teardownRef.current?.()
    teardownRef.current = null

    // Reset the <video> element so a previous src/MediaSource doesn't keep
    // buffering or fire late events on retry/unmount.
    const video = videoRef.current
    if (video) {
      video.removeAttribute('src')
      try {
        video.load()
      } catch {
        // Some browsers throw if load() is called during teardown — safe to ignore.
      }
    }
  }, [clearAfkTimer])

  const startAfkTimer = useCallback((): void => {
    clearAfkTimer()
    afkTimerRef.current = setTimeout(() => {
      setIsAfk(true)
      cleanupStream()
    }, AFK_TIMEOUT_MS)
  }, [clearAfkTimer, cleanupStream])

  const startStream = useCallback(async (): Promise<void> => {
    if (isAfkRef.current) return

    const streamId = ++streamIdRef.current
    const isStale = (): boolean =>
      streamIdRef.current !== streamId || isAfkRef.current
    const resolve = (opts?: {
      bypassCache?: boolean
    }): Promise<ResolvedStream> =>
      tile
        ? resolveTileStreamUrl(config, isStale, opts)
        : resolveStreamUrl(config, opts)

    setIsLoading(true)
    setError(null)
    setNeedsTap(false)
    cleanupStream()

    const video = videoRef.current
    if (!video) return

    // Mobile autoplay policy requires muted + playsInline to be TRUE ON THE
    // ELEMENT at play() time. React's `muted` attribute is not reliably
    // reflected during SSR/hydration (facebook/react#10389), which makes the
    // first play() throw NotAllowedError on mobile — set the properties
    // imperatively so autoplay is always eligible.
    video.muted = true
    video.defaultMuted = true
    video.playsInline = true

    const resolved = await resolve()
    if (isStale()) return
    if ('error' in resolved) {
      setError(resolved.error)
      setIsLoading(false)
      return
    }

    const token = createStreamToken({
      config,
      streamUrl: resolved.url,
      resolveFresh: () => resolve({ bypassCache: true }),
    })

    const onPlaybackStarted = (): void => {
      if (isStale()) return
      setIsLoading(false)
      setNeedsTap(false)
      startAfkTimer()
      onPlaying(() => isAfkRef.current)
    }
    video.addEventListener('playing', onPlaybackStarted, { once: true })
    const detachPlaying = (): void =>
      video.removeEventListener('playing', onPlaybackStarted)

    /** Terminal failure for this stream: stop it + surface the message. */
    const fail = (message: string): void => {
      if (isStale()) return
      token.stop()
      detachPlaying()
      setError(message)
      setIsLoading(false)
    }

    const play = async (): Promise<void> => {
      if (isStale()) return
      try {
        await video.play()
      } catch (e) {
        if (isStale()) return
        // Transient: a new load interrupted play(), or the browser aborted it
        // (common while iOS settles after exiting native fullscreen). The
        // `playing` listener still fires once playback starts.
        if (
          e instanceof Error &&
          (e.name === 'AbortError' || e.message.includes('interrupted'))
        ) {
          return
        }
        // Autoplay blocked (no user gesture — e.g. iOS Low Power Mode): the
        // stream is fine, it just needs a tap. The 'playing' listener stays
        // attached.
        if (e instanceof Error && e.name === 'NotAllowedError') {
          freezeFrame(video, canvasRef.current, isStale)
          setIsLoading(false)
          setNeedsTap(true)
          return
        }
        fail('Playback failed')
      }
    }

    const detachPlayer = attachPlayer({
      video,
      config,
      streamUrl: resolved.url,
      token,
      capQualityToSize: tile,
      isStale,
      onReady: () => void play(),
      onFail: fail,
    })
    if (!detachPlayer) {
      fail('HLS not supported')
      return
    }

    teardownRef.current = (): void => {
      token.stop()
      detachPlaying()
      detachPlayer()
    }
  }, [tile, config, cleanupStream, startAfkTimer, onPlaying])

  const restart = useCallback((): void => void startStream(), [startStream])

  const tapToPlay = useCallback((): void => {
    // Inside the click gesture, play() is allowed. The existing 'playing'
    // listener clears the overlay + starts the AFK timer. If play still
    // fails (stream died meanwhile), fall back to a full restart.
    videoRef.current?.play().catch(restart)
  }, [restart])

  const keepWatching = useCallback((): void => {
    // Update the ref synchronously so the guard at the top of `startStream`
    // doesn't bail before `setIsAfk(false)` is flushed on the next render.
    isAfkRef.current = false
    setIsAfk(false)
    restart()
  }, [restart])

  // Another viewer in the group was told to continue. Deferred a frame for the
  // same reason as the effect below.
  useEffect(() => {
    if (!resumeSignal || !isAfkRef.current) return
    const raf = requestAnimationFrame(keepWatching)
    return (): void => cancelAnimationFrame(raf)
  }, [resumeSignal, keepWatching])

  // Start on mount and config change. Deferred a frame so startStream's
  // initial setState isn't run synchronously inside the effect body.
  useEffect(() => {
    const raf = requestAnimationFrame(restart)
    return (): void => {
      cancelAnimationFrame(raf)
      // Mark a start still waiting on its URL as stale. Otherwise it carries on
      // after unmount and plays the stream into a detached <video>.
      streamIdRef.current += 1
      cleanupStream()
    }
  }, [restart, cleanupStream])

  // Any interaction starts the idle countdown over.
  const isCounting = !isLoading && !error && !isAfk
  useEffect(() => {
    if (!isCounting) return

    window.addEventListener('mousemove', startAfkTimer)
    window.addEventListener('keydown', startAfkTimer)
    window.addEventListener('touchstart', startAfkTimer, { passive: true })

    return (): void => {
      window.removeEventListener('mousemove', startAfkTimer)
      window.removeEventListener('keydown', startAfkTimer)
      window.removeEventListener('touchstart', startAfkTimer)
    }
  }, [isCounting, startAfkTimer])

  return {
    videoRef,
    canvasRef,
    isLoading,
    error,
    needsTap,
    isAfk,
    restart,
    tapToPlay,
    keepWatching,
  }
}
