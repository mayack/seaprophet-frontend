import type { WebcamConfig } from '@/api/sargo/interfaces/webcam'
import { cacheTtlFor, refreshIntervalMs } from '@/lib/webcamProviders'
import type { ResolvedStream } from './streamUrl'

/** Keeps one stream's URL token current while it plays. */
export interface StreamToken {
  /** The URL with the newest token params, where it already carries them. */
  apply: (url: string) => string
  /**
   * Get a new token now. Returns the new stream URL, or null when the
   * provider didn't give one.
   */
  renew: () => Promise<string | null>
  stop: () => void
}

/**
 * Token-bearing origins expire on a hard clock, and the CDN echoes the token
 * used for the playlist into every segment instead of re-signing — so without
 * this the stream dies mid-watch at the token's cutoff. Re-resolve well before
 * then and apply the new params per request; playback never reloads and the
 * viewer sees nothing. A freshly minted token validates a segment path
 * discovered under an older one, because these signatures cover time, not path.
 *
 * For providers whose URLs don't expire it does nothing until `renew`.
 */
export function createStreamToken({
  config,
  streamUrl,
  resolveFresh,
}: {
  config: WebcamConfig
  streamUrl: string
  /** Resolve the stream again, past any cache. */
  resolveFresh: () => Promise<ResolvedStream>
}): StreamToken {
  let params: URLSearchParams | null = null
  let timer: ReturnType<typeof setInterval> | null = null

  const renew = async (): Promise<string | null> => {
    const next = await resolveFresh()
    if ('error' in next) return null
    try {
      params = new URL(next.url).searchParams
    } catch {
      // Keep the previous token rather than dropping to none.
    }
    return next.url
  }

  // The cache TTL is passed in because a refresh does NOT get a freshly
  // minted token: polvo may hand back one already that old, so the usable
  // margin is (token life - cache TTL). See refreshIntervalMs.
  const refreshEvery = refreshIntervalMs(
    streamUrl,
    cacheTtlFor(config.website_url, config.cache)
  )
  if (refreshEvery && config.website_url) {
    params = new URL(streamUrl).searchParams
    timer = setInterval(() => void renew(), refreshEvery)
  }

  return {
    apply: (url) => (params ? withParams(url, params) : url),
    renew,
    stop: (): void => {
      if (timer) clearInterval(timer)
    },
  }
}

/** Overwrite the params a URL already has with newer values. */
function withParams(url: string, params: URLSearchParams): string {
  try {
    const next = new URL(url)
    let changed = false
    params.forEach((value, key) => {
      if (next.searchParams.has(key)) {
        next.searchParams.set(key, value)
        changed = true
      }
    })
    return changed ? next.toString() : url
  } catch {
    return url
  }
}
