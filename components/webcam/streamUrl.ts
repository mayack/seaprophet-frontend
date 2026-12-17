import type { WebcamConfig } from '@/api/sargo/interfaces/webcam'
import { fetchWebcamUrl } from '@/lib/appApi'
import {
  cacheTtlFor,
  resolvesInBrowser,
  shouldBypassProxy,
} from '@/lib/webcamProviders'

export type ResolvedStream = { url: string } | { error: string }

interface ResolveOptions {
  bypassCache?: boolean
}

/**
 * Route through /api/proxy when the cam needs a Referer header.
 *
 * Per-viewer providers are exempt: polvo mints their URL for the visitor, so
 * fetching it from our server means the server's address requests a URL signed
 * for the visitor's — a guaranteed 403 with nothing in the response to say why.
 * `shouldBypassProxy` owns that decision; see lib/webcamProviders.ts.
 */
export function proxiedUrl(url: string, referer?: string): string {
  if (!referer || shouldBypassProxy(url)) return url
  return `/api/proxy?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}`
}

/**
 * Resolve the playable m3u8 for a config: either it's configured directly,
 * or we scrape it from the cam provider's page via polvo.
 */
export async function resolveStreamUrl(
  config: WebcamConfig,
  opts?: ResolveOptions
): Promise<ResolvedStream> {
  if (config.url) return { url: config.url }

  if (!config.website_url) return { error: 'No stream URL configured' }

  try {
    const result = await fetchWebcamUrl({
      websiteUrl: config.website_url,
      containerId: config.container_id,
      autoPlay: config.autoplay ?? true,
      // Never cache a resolved URL for longer than its token can survive —
      // the Strapi default of 300 happens to equal one provider's exact token
      // lifetime, which handed later viewers an already-dead URL. 0 forces a
      // fresh mint, used when refreshing a token mid-playback.
      cacheExpiration: opts?.bypassCache
        ? 0
        : cacheTtlFor(config.website_url, config.cache),
    })
    if (result.error || !result.data?.m3u8Url) {
      return {
        error: result.error?.includes('404')
          ? 'Camera is offline'
          : 'Failed to load stream',
      }
    }
    return { url: result.data.m3u8Url }
  } catch {
    return { error: 'Failed to load stream' }
  }
}

let browserResolveQueue: Promise<unknown> = Promise.resolve()

/**
 * resolveStreamUrl for tiles: pages polvo has to open in a browser go one at
 * a time. polvo doesn't limit these itself, so eight cold tiles would mean
 * eight Chromium launches at once on a box shared with the forecast pipeline —
 * and Camaramar rotates its session cookie on use, so parallel runs could
 * retire the login between them. Cached pages return in ~0.2s, so the queue is
 * only felt on a cold start. A tile closed while waiting gives up its turn.
 */
export function resolveTileStreamUrl(
  config: WebcamConfig,
  isStale: () => boolean,
  opts?: ResolveOptions
): Promise<ResolvedStream> {
  if (
    config.url ||
    !config.website_url ||
    !resolvesInBrowser(config.website_url)
  ) {
    return resolveStreamUrl(config, opts)
  }
  const turn = browserResolveQueue.then(() =>
    isStale() ? { error: 'Cancelled' } : resolveStreamUrl(config, opts)
  )
  browserResolveQueue = turn
  return turn
}
