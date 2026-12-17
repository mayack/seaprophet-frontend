import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/api/sargo/session'
import { GET } from '@/app/api/proxy/route'

vi.mock('@/api/sargo/session', () => ({ getCurrentUser: vi.fn() }))

const upstream = vi.fn<typeof fetch>()

function proxyRequest(target: string): NextRequest {
  return new NextRequest(
    `https://app.test/api/proxy?url=${encodeURIComponent(target)}`,
    { headers: { cookie: 'TOKEN_SARGO=made-up' } }
  )
}

describe('GET /api/proxy', () => {
  beforeEach(() => {
    upstream.mockResolvedValue(new Response('segment'))
    vi.stubGlobal('fetch', upstream)
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 1,
    } as Awaited<ReturnType<typeof getCurrentUser>>)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('refuses a session cookie that does not resolve to a user', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    const res = await GET(proxyRequest('https://cdn.iol.pt/a.ts'))
    expect(res.status).toBe(403)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('passes a signed URL upstream exactly as given', async () => {
    const signed = 'https://cdn.iol.pt/a.ts?token=ab%2Bcd%2Fef%3D%3D'
    const res = await GET(proxyRequest(signed))
    expect(res.status).toBe(200)
    expect(upstream.mock.calls[0][0]).toBe(signed)
  })

  it('refuses a host that is not a known webcam provider', async () => {
    const res = await GET(proxyRequest('https://example.com/a.ts'))
    expect(res.status).toBe(403)
    expect(upstream).not.toHaveBeenCalled()
  })
})
