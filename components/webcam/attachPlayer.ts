import Hls, { type ErrorData } from 'hls.js'
import type { WebcamConfig } from '@/api/sargo/interfaces/webcam'
import { isRecoverable, shouldBypassProxy } from '@/lib/webcamProviders'
import type { StreamToken } from './streamToken'
import { proxiedUrl } from './streamUrl'

interface PlayerOptions {
  video: HTMLVideoElement
  config: WebcamConfig
  /** The resolved playlist, before any proxying. */
  streamUrl: string
  token: StreamToken
  /** Don't load more quality than the player's size can show. */
  capQualityToSize: boolean
  /** True once this stream was replaced or paused: ignore what it still says. */
  isStale: () => boolean
  /** The stream can play. */
  onReady: () => void
  /** The stream is over, with a message for the viewer. */
  onFail: (message: string) => void
}

/**
 * Load a stream into the video: with hls.js where it runs, else with the
 * browser's own HLS. Returns what detaches it, or null when neither works.
 */
export function attachPlayer(options: PlayerOptions): (() => void) | null {
  if (Hls.isSupported()) return attachHlsJs(options)
  if (options.video.canPlayType('application/vnd.apple.mpegurl')) {
    return attachNative(options)
  }
  return null
}

function attachHlsJs({
  video,
  config,
  streamUrl,
  token,
  capQualityToSize,
  isStale,
  onReady,
  onFail,
}: PlayerOptions): () => void {
  let playlistUrl = proxiedUrl(streamUrl, config.referer)
  const name = config.name ?? 'stream'

  const hls = new Hls({
    // Start at the live edge with a small buffer and offload parsing to a
    // worker so playback begins after a few segments instead of filling a
    // large buffer first — much faster perceived startup for live cams.
    enableWorker: true,
    lowLatencyMode: true,
    capLevelToPlayerSize: capQualityToSize,
    backBufferLength: 30,
    maxBufferLength: 18,
    maxMaxBufferLength: 30,
    // How many segments back from the live edge playback begins, and by far
    // the biggest lever on perceived load time — because it is measured in
    // SEGMENTS, and a segment is whatever the provider decided.
    //
    // Camaramar publishes 10-second segments of 1080p at 4.4 Mbps, i.e.
    // ~5.2 MB each, with only three in the chunklist. So the previous value
    // of 3 meant downloading ~15.7 MB before the first frame AND watching
    // footage up to 30 seconds old — on a surf cam, where the whole point is
    // what the water is doing now.
    //
    // 2 halves the wait to ~10.4 MB and the staleness to ~20s while keeping
    // one segment of slack. 1 would be faster still, but with only three
    // segments published and no lower-bitrate rendition to fall back to it
    // leaves no margin at all: one slow fetch and the viewer stalls.
    //
    // Worth re-checking if a provider with short segments is added — at 2s
    // segments this costs almost nothing, and the calculus changes entirely.
    liveSyncDurationCount: 2,
    liveMaxLatencyDurationCount: 8,
    // Always set: besides proxying, this is where an aging token gets
    // swapped for the current one on every playlist and segment request.
    xhrSetup: (xhr, url): void => {
      // Don't double-proxy: segments rewritten by the proxy already
      // route through /api/proxy, but hls.js resolves them to absolute
      // URLs (e.g. https://seaprophet.com/api/proxy?...).
      const isProxied =
        url.startsWith('/api/proxy') ||
        url.startsWith(`${window.location.origin}/api/proxy`)
      xhr.open(
        'GET',
        isProxied ? url : proxiedUrl(token.apply(url), config.referer),
        true
      )
    },
  })

  // One bounded re-resolve per stream, so a genuinely dead cam still fails
  // instead of retrying forever.
  let recovered = false
  const recover = async (): Promise<void> => {
    recovered = true
    const renewedUrl = await token.renew()
    if (isStale()) return
    if (!renewedUrl) {
      onFail('Stream unavailable')
      return
    }
    playlistUrl = proxiedUrl(renewedUrl, config.referer)
    // Refused before the playlist ever loaded, there is nothing to resume:
    // startLoad would request nothing and leave the viewer loading forever.
    if (hls.levels.length === 0) hls.loadSource(playlistUrl)
    else hls.startLoad()
  }

  // A drop mid-playback gets one reload; playing again earns another.
  let canReload = false
  const allowReload = (): void => {
    canReload = true
  }
  video.addEventListener('playing', allowReload)

  hls.on(Hls.Events.MANIFEST_PARSED, onReady)
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (isStale() || !data.fatal) return
    const code = data.response?.code
    // A stale token is not a dead camera. Where the provider is known to
    // expire URLs, re-mint once and resume rather than surfacing an error —
    // previously a 401 fell through to the generic branch and read as a
    // broken cam, with no way to tell the two apart from the UI.
    if (!recovered && isRecoverable(data.url ?? streamUrl, code)) {
      void recover()
      return
    }
    if (canReload && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      canReload = false
      console.warn(
        `[webcam] ${name} dropped mid-playback ` +
          `(${data.details}${code ? ` ${code}` : ''}) — reloading`
      )
      hls.loadSource(playlistUrl)
      return
    }
    onFail(failureMessage(data, name))
  })
  hls.loadSource(playlistUrl)
  hls.attachMedia(video)

  return (): void => {
    video.removeEventListener('playing', allowReload)
    // Detaches all of its own listeners + the media element.
    hls.destroy()
  }
}

/** What to tell the viewer about a fatal hls.js error. */
function failureMessage(data: ErrorData, name: string): string {
  const code = data.response?.code
  if (code === 404) return 'Camera is offline'
  if (code === 403 && shouldBypassProxy(data.url ?? '')) {
    // Scoped deliberately to the per-viewer provider: a 403 from one of
    // those means the URL was signed for a different address than this
    // browser is fetching from — a stale mint, or the visitor reaching
    // us over IPv6 while the stream host is IPv4-only. From the user's
    // side that is indistinguishable from a dead camera, which is how it
    // went unnoticed once already.
    console.warn(
      `[webcam] 403 from ${name} — the URL was signed ` +
        'for a different address than this browser is using'
    )
    return 'Stream unavailable'
  }
  return data.details === 'manifestLoadError'
    ? 'Failed to load stream'
    : 'Stream error'
}

/**
 * Native HLS (iOS Safari — no MSE, so hls.js is unsupported there).
 * There is no request hook here, so a token cannot be swapped per
 * segment: Safari replays whatever the playlist gave it. Short-token
 * providers therefore still end at the token's cutoff on iOS, and the
 * refresh timer only helps the next load.
 */
function attachNative({
  video,
  config,
  streamUrl,
  onReady,
  onFail,
}: PlayerOptions): () => void {
  video.src = proxiedUrl(streamUrl, config.referer)
  video.onloadedmetadata = onReady
  video.onerror = (): void => onFail('Playback error')

  return (): void => {
    video.onloadedmetadata = null
    video.onerror = null
  }
}
