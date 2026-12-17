'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/** Safari's own fullscreen API, which the DOM types leave out. */
type WebkitDocument = Document & { webkitFullscreenElement?: Element }
type WebkitVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void
  webkitExitFullscreen?: () => void
}

/** How long iOS needs to finish tearing down its native player. */
const NATIVE_EXIT_DELAY_MS = 300

function hasFullscreenElement(): boolean {
  const doc = document as WebkitDocument
  return !!(doc.fullscreenElement || doc.webkitFullscreenElement)
}

/**
 * Fullscreen for a video: the toggle, whether it's on, and the F hotkey.
 *
 * iOS uses its native video fullscreen player (webkitbegin/endfullscreen),
 * which doesn't update document.fullscreenElement — hence the ref. When that
 * player closes, iOS tears down the hls.js MediaSource pipeline and leaves
 * the inline <video> dead, so `onNativeExit` should rebuild the stream. This is
 * keyed off the native fullscreen event itself, not the OS: desktop and Android
 * use the standard Fullscreen API, where playback keeps running and no reload
 * is needed.
 */
export function useVideoFullscreen({
  videoRef,
  hotkey,
  onNativeExit,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>
  /** Whether F toggles it right now. */
  hotkey: boolean
  onNativeExit: () => void
}): { isFullscreen: boolean; toggleFullscreen: () => void } {
  const [isFullscreen, setIsFullscreen] = useState(false)
  const isNativeRef = useRef(false)

  const toggleFullscreen = useCallback((): void => {
    const video = videoRef.current as WebkitVideo | null
    if (!video) return

    if (hasFullscreenElement() || isNativeRef.current) {
      if (document.exitFullscreen) void document.exitFullscreen()
      else video.webkitExitFullscreen?.()
    } else if (video.webkitEnterFullscreen) {
      video.webkitEnterFullscreen()
    } else {
      void video.requestFullscreen?.()
    }
  }, [videoRef])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const sync = (): void =>
      setIsFullscreen(hasFullscreenElement() || isNativeRef.current)

    let exitTimer: ReturnType<typeof setTimeout> | null = null
    const onNativeBegin = (): void => {
      isNativeRef.current = true
      sync()
    }
    const onNativeEnd = (): void => {
      isNativeRef.current = false
      sync()
      // Re-initializing mid-transition makes play() abort.
      exitTimer = setTimeout(onNativeExit, NATIVE_EXIT_DELAY_MS)
    }

    // Initial sync deferred a frame so state isn't set synchronously in the
    // effect body.
    const initialRaf = requestAnimationFrame(sync)
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    video.addEventListener('webkitbeginfullscreen', onNativeBegin)
    video.addEventListener('webkitendfullscreen', onNativeEnd)

    return (): void => {
      cancelAnimationFrame(initialRaf)
      if (exitTimer) clearTimeout(exitTimer)
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
      video.removeEventListener('webkitbeginfullscreen', onNativeBegin)
      video.removeEventListener('webkitendfullscreen', onNativeEnd)
    }
  }, [videoRef, onNativeExit])

  useEffect(() => {
    if (!hotkey) return

    const handler = (e: KeyboardEvent): void => {
      if (e.key !== 'f' && e.key !== 'F') return
      // A multiview is open on top of this viewer.
      if (document.querySelector('[data-multiview-panel]')) return
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea') return
      e.preventDefault()
      toggleFullscreen()
    }

    window.addEventListener('keydown', handler)
    return (): void => window.removeEventListener('keydown', handler)
  }, [hotkey, toggleFullscreen])

  return { isFullscreen, toggleFullscreen }
}
