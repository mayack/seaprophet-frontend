'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { WebcamConfig } from '@/api/sargo/interfaces/webcam'
import { fetchWebcamUrl } from '@/lib/appApi'
import { cacheTtlFor, isPrefetchable } from '@/lib/webcamProviders'

/**
 * Warm the OTHER cams on this spot, so switching is quick.
 *
 * Deliberately warms the SERVER's cache rather than holding URLs here. A
 * client-side URL goes stale — Camaramar's live ~25 minutes — so a prefetch on
 * arrival used after a longer visit would hand the player a dead URL and turn
 * a saved wait into a broken cam. Asking again costs one round trip and hits a
 * warm cache (~2ms server-side) instead of a cold extraction (~4s).
 *
 * Only cams that need resolving: one configured with a direct `url` has
 * nothing to fetch. Sequential, not parallel — for a login-gated provider each
 * resolve is a Chromium launch on a box that shares its memory with the
 * forecast pipeline, and La Espasa has four cams. Firing them at once would
 * turn a convenience into a spike.
 *
 * Call it only after the first cam is PLAYING, so it never competes with the
 * stream the viewer is actually waiting for. `isAway` stops it once the viewer
 * has left the tab.
 */
export function useWarmOtherCams({
  configs,
  playing,
  enabled,
}: {
  configs: WebcamConfig[]
  playing: WebcamConfig
  enabled: boolean
}): (isAway: () => boolean) => Promise<void> {
  // Which cams were already warmed. Survives switches; reset only on remount.
  const warmedRef = useRef<Set<string>>(new Set())
  const abortRef = useRef<AbortController | null>(null)
  const playingUrl = playing.website_url

  // Stop on unmount (spot switched, panel closed) or when this spot's cams
  // change — it must not keep resolving cams nobody here will watch.
  useEffect(() => {
    return (): void => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [configs])

  return useCallback(
    async (isAway) => {
      if (!enabled || configs.length < 2) return
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      for (const cam of configs) {
        if (controller.signal.aborted || isAway()) return
        const target = cam.website_url
        if (!target || cam.url) continue // Direct URL: already resolved.
        if (target === playingUrl) continue
        // Short-token providers must not be warmed: the token starts aging the
        // moment it is minted, so warming spends its life before anyone watches
        // and makes the switch worse than not warming at all.
        if (!isPrefetchable(target)) continue
        if (warmedRef.current.has(target)) continue
        warmedRef.current.add(target)
        try {
          await fetchWebcamUrl(
            {
              websiteUrl: target,
              containerId: cam.container_id,
              autoPlay: cam.autoplay ?? true,
              cacheExpiration: cacheTtlFor(target, cam.cache),
            },
            controller.signal
          )
        } catch {
          // Best effort: a cam that fails to warm just costs its own wait later.
          warmedRef.current.delete(target)
        }
      }
    },
    [enabled, configs, playingUrl]
  )
}
