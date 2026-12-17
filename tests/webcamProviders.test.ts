import { describe, expect, it } from 'vitest'
import {
  cacheTtlFor,
  isPrefetchable,
  isRecoverable,
  ORIGIN_RULES,
  originRuleFor,
  PAGE_RULES,
  pageRuleFor,
  refreshIntervalMs,
  resolvesInBrowser,
  shouldBypassProxy,
} from '@/lib/webcamProviders'

const SURFTOTAL_PAGE = 'https://www.surftotal.com/camaras-report/guincho'
const SURFTOTAL_STREAM = 'https://stream.surftotal.com/live/a.m3u8?token=x'
const BEACHCAM_STREAM =
  'https://video-auth1.iol.pt/auth-beachcam/bclagide/playlist.m3u8'
const RTSP_STREAM = 'https://msk.rtsp.me/abc/hls/x.m3u8'
const UNKNOWN = 'https://cams.example.com/live.m3u8'

describe('matching a host to its rules', () => {
  it('matches the host itself and its subdomains, in any case', () => {
    expect(pageRuleFor('https://surftotal.com/x')?.match).toBe('surftotal.com')
    expect(pageRuleFor('https://WWW.SurfTotal.com/x')?.match).toBe(
      'surftotal.com'
    )
    expect(originRuleFor(RTSP_STREAM)?.match).toBe('rtsp.me')
  })

  it('does not match a lookalike host, or a name in the path', () => {
    expect(pageRuleFor('https://notsurftotal.com/x')).toBeUndefined()
    expect(pageRuleFor('https://surftotal.com.example.com/')).toBeUndefined()
    expect(originRuleFor('https://example.com/rtsp.me/x.m3u8')).toBeUndefined()
  })

  it('treats a stream host as a stream, not as a page of its parent', () => {
    expect(pageRuleFor(SURFTOTAL_STREAM)).toBeUndefined()
    expect(originRuleFor(SURFTOTAL_STREAM)?.match).toBe('stream.surftotal.com')
    expect(originRuleFor(SURFTOTAL_PAGE)).toBeUndefined()
  })

  it.each([undefined, null, '', 'not a url', '/api/proxy?url=x'])(
    'has no rules for %o',
    (url) => {
      expect(pageRuleFor(url)).toBeUndefined()
      expect(originRuleFor(url)).toBeUndefined()
    }
  )
})

describe('cacheTtlFor', () => {
  it('caps the stored value at what the provider can sustain', () => {
    expect(cacheTtlFor(SURFTOTAL_PAGE, 300)).toBe(150)
    expect(cacheTtlFor(SURFTOTAL_PAGE, null)).toBe(150)
  })

  it('keeps a stored value below the cap', () => {
    expect(cacheTtlFor(SURFTOTAL_PAGE, 60)).toBe(60)
  })

  it('uses the stored value, then the fallback, for unknown hosts', () => {
    expect(cacheTtlFor(UNKNOWN, 900)).toBe(900)
    expect(cacheTtlFor(UNKNOWN, null)).toBe(300)
    expect(cacheTtlFor(UNKNOWN, undefined, 45)).toBe(45)
  })
})

describe('resolving ahead of time', () => {
  it('knows which pages need a browser, and assumes so when unknown', () => {
    expect(resolvesInBrowser(SURFTOTAL_PAGE)).toBe(true)
    expect(resolvesInBrowser('https://beachcam.meo.pt/livecams/x/')).toBe(false)
    expect(resolvesInBrowser(UNKNOWN)).toBe(true)
  })

  it('never warms a provider whose token would be spent by then', () => {
    expect(isPrefetchable(SURFTOTAL_PAGE)).toBe(false)
    expect(isPrefetchable('https://beachcam.meo.pt/livecams/x/')).toBe(true)
    expect(isPrefetchable(UNKNOWN)).toBe(true)
    expect(isPrefetchable(null)).toBe(true)
  })
})

describe('isRecoverable', () => {
  it('re-resolves an expired token', () => {
    expect(isRecoverable(SURFTOTAL_STREAM, 401)).toBe(true)
    expect(isRecoverable(BEACHCAM_STREAM, 403)).toBe(true)
  })

  it('treats anything else as the camera being offline', () => {
    expect(isRecoverable(BEACHCAM_STREAM, 404)).toBe(false)
    expect(isRecoverable(SURFTOTAL_STREAM, undefined)).toBe(false)
    expect(isRecoverable(UNKNOWN, 403)).toBe(false)
  })
})

describe('shouldBypassProxy', () => {
  it('keeps streams tied to one viewer out of the proxy', () => {
    expect(shouldBypassProxy(RTSP_STREAM)).toBe(true)
    expect(shouldBypassProxy(SURFTOTAL_STREAM)).toBe(false)
    expect(shouldBypassProxy(UNKNOWN)).toBe(false)
  })
})

describe('refreshIntervalMs', () => {
  it('is null for streams that do not expire', () => {
    expect(refreshIntervalMs(BEACHCAM_STREAM)).toBeNull()
    expect(refreshIntervalMs(UNKNOWN)).toBeNull()
  })

  it('allows for a refreshed token already being as old as the cache', () => {
    expect(refreshIntervalMs(SURFTOTAL_STREAM)).toBe(240_000)
    expect(refreshIntervalMs(SURFTOTAL_STREAM, 150)).toBe(120_000)
  })

  it('never drops to zero when the cache outlives the token', () => {
    expect(refreshIntervalMs(SURFTOTAL_STREAM, 900)).toBe(24_000)
  })

  it('refreshes Surftotal before its token dies', () => {
    const tokenLifeSec = originRuleFor(SURFTOTAL_STREAM)?.urlTtlSec ?? 0
    const cacheSec = cacheTtlFor(SURFTOTAL_PAGE, 300)
    const refreshMs = refreshIntervalMs(SURFTOTAL_STREAM, cacheSec) ?? Infinity
    expect(cacheSec + refreshMs / 1000).toBeLessThan(tokenLifeSec)
  })
})

describe('the rule tables', () => {
  it.each([
    ['page', PAGE_RULES],
    ['origin', ORIGIN_RULES],
  ])('lists each %s host once, as a bare lowercase host', (_, rules) => {
    const hosts = rules.map((rule) => rule.match)
    expect(new Set(hosts).size).toBe(hosts.length)
    for (const host of hosts) {
      expect(new URL(`https://${host}`).hostname).toBe(host)
    }
  })

  it('can re-resolve every stream that is known to expire', () => {
    const expiring = ORIGIN_RULES.filter((rule) => rule.urlTtlSec)
    expect(expiring.length).toBeGreaterThan(0)
    for (const rule of expiring) expect(rule.recoverOn).toContain(401)
  })
})
