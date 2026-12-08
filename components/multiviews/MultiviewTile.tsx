'use client'

import React, { useEffect, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import {
  normalizeWebcams,
  type WebcamConfig,
} from '@/api/sargo/interfaces/webcam'
import {
  SHOW_ON_WEBCAM_HOVER,
  WebcamViewer,
} from '@/components/common/WebcamViewer'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { fetchSpotSummary, isAbortError, redirectToSignIn } from '@/lib/appApi'
import { cn } from '@/lib/utils'

type TileState =
  | { status: 'loading' }
  | { status: 'loaded'; spot: SpotSummary; webcams: WebcamConfig[] }
  | { status: 'not-found' }
  | { status: 'error' }

interface MultiviewTileProps {
  spotId: number
  isSaving: boolean
  onRemove: (spotId: number) => void
  onOpenSpot: (spot: SpotSummary) => void
  onKeepWatching: () => void
  resumeSignal: number
}

/** One spot's live webcam in a multiview, with its name and a remove button. */
export function MultiviewTile({
  spotId,
  isSaving,
  onRemove,
  onOpenSpot,
  onKeepWatching,
  resumeSignal,
}: MultiviewTileProps): React.JSX.Element {
  const [state, setState] = useState<TileState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  // The spot index only has each spot's first cam and not its full config
  // (referer, cache), so the tile asks for the spot itself.
  useEffect(() => {
    const controller = new AbortController()
    fetchSpotSummary(spotId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        if (result.status === 'unauthenticated') {
          redirectToSignIn()
          return
        }
        if (result.status === 'not-found') {
          setState(result)
          return
        }
        setState({
          ...result,
          // The browser caches this route for a few minutes, so just after a
          // deploy it can still answer without `webcams`.
          webcams: result.webcams ?? normalizeWebcams(result.spot.webcam),
        })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return
        setState({ status: 'error' })
      })
    return (): void => controller.abort()
  }, [spotId, attempt])

  const retry = (): void => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  const spot = state.status === 'loaded' ? state.spot : null

  return (
    <div
      data-webcam
      data-theme="dark"
      className="relative aspect-video min-h-0 min-w-0 overflow-hidden rounded-lg bg-card text-sm text-card-foreground lg:aspect-auto"
    >
      {state.status === 'loaded' && state.webcams.length > 0 ? (
        <WebcamViewer
          tile
          configs={state.webcams}
          onKeepWatching={onKeepWatching}
          resumeSignal={resumeSignal}
          className="absolute inset-0 aspect-auto"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
          {state.status === 'loading' ? (
            <Spinner className="size-8" />
          ) : state.status === 'error' ? (
            <>
              Couldn’t load this webcam
              <Button variant="overlay" onClick={retry}>
                <RefreshCw />
                Retry
              </Button>
            </>
          ) : (
            'This spot no longer has a webcam'
          )}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
        {spot ? (
          <Button
            variant="overlay"
            size="xs"
            className="pointer-events-auto min-w-0 shrink"
            onClick={() => onOpenSpot(spot)}
          >
            <span className="truncate">{spot.name}</span>
          </Button>
        ) : (
          <span />
        )}
        <Button
          variant="overlay"
          size="icon-xs"
          className={cn('pointer-events-auto', SHOW_ON_WEBCAM_HOVER)}
          aria-label={
            spot
              ? `Remove ${spot.name} from multiview`
              : 'Remove from multiview'
          }
          disabled={isSaving}
          onClick={() => onRemove(spotId)}
        >
          <X />
        </Button>
      </div>
    </div>
  )
}
