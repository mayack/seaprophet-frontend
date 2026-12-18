'use client'

import { useEffect, useState } from 'react'
import { Expand, Play, RefreshCw, Shrink } from 'lucide-react'
import type { WebcamConfig } from '@/api/sargo/interfaces/webcam'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useVideoFullscreen } from './useVideoFullscreen'
import { useWarmOtherCams } from './useWarmOtherCams'
import { useWebcamStream } from './useWebcamStream'

/** Loading for longer than this shows "This camera takes longer to load". */
const SLOW_LOAD_NOTICE_MS = 6000

/**
 * For a button over the video. With a mouse it stays hidden until the pointer
 * is over the enclosing `data-webcam` element, or the button has keyboard
 * focus. Touch screens have no hover, so there it always shows.
 */
export const SHOW_ON_WEBCAM_HOVER =
  'pointer-fine:[&:not([data-webcam]:hover_*,:focus-visible)]:opacity-0'

interface WebcamViewerProps {
  configs: WebcamConfig[]
  className?: string
  /**
   * One of several viewers playing at once (a multiview). Keeps each one light:
   * no warming of the spot's other cams, no F hotkey (every tile would
   * answer it), page resolves that need a browser take turns, and the stream
   * quality is capped to the tile's size where the provider offers a choice.
   */
  tile?: boolean
  /** Replaces this viewer's own "Continue" so a group can resume together. */
  onKeepWatching?: () => void
  /** Bump to resume this viewer if it paused on "Still watching?". */
  resumeSignal?: number
}

export function WebcamViewer({
  configs,
  className,
  tile = false,
  onKeepWatching,
  resumeSignal = 0,
}: WebcamViewerProps): React.JSX.Element {
  const [activeIndex, setActiveIndex] = useState(0)
  const config = configs[activeIndex] ?? configs[0]

  const warmOtherCams = useWarmOtherCams({
    configs,
    playing: config,
    enabled: !tile,
  })
  const {
    videoRef,
    canvasRef,
    isLoading,
    error,
    needsTap,
    isAfk,
    restart,
    tapToPlay,
    keepWatching,
  } = useWebcamStream({ config, tile, resumeSignal, onPlaying: warmOtherCams })

  const isLoaded = !isLoading && !error && !isAfk
  const { isFullscreen, toggleFullscreen } = useVideoFullscreen({
    videoRef,
    hotkey: isLoaded && !tile,
    onNativeExit: restart,
  })

  return (
    <div
      data-webcam
      data-theme="dark"
      className={cn(
        // Always a full-width 16:9 stage. Feeds with a different aspect
        // (e.g. square cams) are scaled to the stage height and centered
        // (object-contain), leaving bars at the sides instead of growing
        // the panel vertically. shrink-0 is load-bearing: the panel body is a
        // scrollable column flexbox, and overflow-hidden zeroes this item's
        // automatic minimum size — without shrink-0 the stage flex-shrinks to
        // 0 height whenever the panel content overflows (i.e. always).
        'relative aspect-video w-full shrink-0 overflow-hidden bg-card text-card-foreground',
        className
      )}
    >
      <video
        ref={videoRef}
        className={cn('size-full object-contain', needsTap && 'invisible')}
        playsInline
        muted
        autoPlay
        // "auto", not "metadata": decode the first frame immediately so the
        // tap-to-play snapshot (blocked autoplay) is ready without a lag. The
        // extra fetch is one segment — noise next to actually streaming.
        preload="auto"
      />
      {/* Frozen frame shown while the tap-to-play overlay is up. iOS paints its
          own play glyph INSIDE the video's UA shadow DOM when autoplay is
          blocked and modern WebKit ignores the ::-webkit-media-controls-*
          pseudo-elements — the only reliable way to hide it is to hide the
          <video> itself, so the current frame is kept on a canvas. */}
      <canvas
        ref={canvasRef}
        aria-hidden
        className={cn(
          // Mirror the video's object-contain so the frozen tap-to-play
          // frame sits exactly where the live frame will appear.
          'pointer-events-none absolute inset-0 size-full object-contain',
          !needsTap && 'hidden'
        )}
      />

      {/* Keyed by cam, so switching starts the slow-load wait over. */}
      {isLoading && !isAfk && <LoadingOverlay key={activeIndex} />}

      {needsTap && !error && !isAfk && (
        <Overlay>
          <Button
            onClick={tapToPlay}
            variant="overlay"
            size="icon-circle"
            aria-label="Play"
          >
            <Play />
          </Button>
        </Overlay>
      )}

      {error && !isAfk && (
        <Overlay>
          <p>{error}</p>
          <Button onClick={restart} variant="overlay" className="mt-4">
            <RefreshCw />
            Retry
          </Button>
        </Overlay>
      )}

      {isAfk && (
        <Overlay>
          <p>Still watching?</p>
          <Button
            onClick={onKeepWatching ?? keepWatching}
            variant="overlay"
            className="mt-4"
          >
            <Play />
            Continue
          </Button>
        </Overlay>
      )}

      {configs.length > 1 && !isAfk && (
        <div
          className={cn(
            'absolute flex gap-2',
            tile ? 'bottom-2 left-2' : 'bottom-4 left-4 sm:bottom-6 sm:left-6'
          )}
        >
          {configs.map((_, i) => (
            <Button
              key={i}
              onClick={() => setActiveIndex(i)}
              size="xs"
              variant="overlay"
              data-active={i === activeIndex || undefined}
            >
              {/* Deliberately ignores `cam.name`. Providers name their pages
                  for their own catalogue ("Leça — L'Kodak (Aterro)", or a raw
                  slug), which is noise on a switcher button and overflows it.
                  Position is what the viewer actually needs. `name` stays on
                  the config for diagnostics — see the warnings in attachPlayer. */}
              {`CAM ${i + 1}`}
            </Button>
          ))}
        </div>
      )}

      {isLoaded && !needsTap && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  onClick={toggleFullscreen}
                  size="icon-sm"
                  variant="overlay"
                  aria-label="Fullscreen"
                  className={cn(
                    'absolute',
                    SHOW_ON_WEBCAM_HOVER,
                    tile
                      ? 'right-2 bottom-2'
                      : 'right-4 bottom-4 sm:right-6 sm:bottom-6'
                  )}
                >
                  {isFullscreen ? <Shrink /> : <Expand />}
                </Button>
              }
            />
            <TooltipContent side="left" sideOffset={10}>
              Fullscreen
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </div>
  )
}

/**
 * "Takes longer to load" only once a load actually has: most cams resolve in
 * ~0.2s (direct URLs, browserless pages, anything polvo has cached), and only a
 * cold browser resolve (Camaramar, Surftotal, ~5s) or a sluggish stream is
 * slow. Timing it is truer than guessing from the provider.
 */
function LoadingOverlay(): React.JSX.Element {
  const [isSlow, setIsSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_LOAD_NOTICE_MS)
    return (): void => clearTimeout(timer)
  }, [])

  return (
    <Overlay>
      <Spinner className="size-8" />
      {isSlow && (
        <p className="mt-4 text-sm">This camera takes longer to load</p>
      )}
    </Overlay>
  )
}

function Overlay({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center">
      {children}
    </div>
  )
}
