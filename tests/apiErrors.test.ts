import { afterEach, describe, expect, it, vi } from 'vitest'
import { BaseApiClient } from '@/lib/baseApiClient'
import { AppError, isAppError } from '@/utils/error'

const token = vi.hoisted(() => ({
  getPolvoToken: vi.fn(async () => 'old'),
  fetchPolvoToken: vi.fn(async () => 'new'),
  clearPolvoTokenCache: vi.fn(async () => {}),
}))
vi.mock('@/api/polvo/token', () => token)
const { withPolvoAuth } = await import('@/api/polvo/withPolvoAuth')

class Client extends BaseApiClient {
  get(endpoint: string): Promise<unknown> {
    return this.fetch(endpoint)
  }
}
const client = new Client('https://api.test')

function respond(status: number, body: unknown = {}): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status }))
  )
}

async function failure(endpoint = '/spots'): Promise<unknown> {
  return client.get(endpoint).then(
    () => expect.unreachable(),
    (error: unknown) => error
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('API errors', () => {
  it.each([
    [401, '/spots', 'auth'],
    [403, '/spots', 'auth'],
    [400, '/auth/local', 'auth'],
    [400, '/spots', 'network'],
    [404, '/spots/9', 'not_found'],
    [500, '/spots', 'network'],
  ] as const)('a %i from %s is a %s error', async (status, endpoint, kind) => {
    respond(status, { error: { message: 'Nope' } })
    const error = await failure(endpoint)
    expect(isAppError(error, kind)).toBe(true)
    expect((error as AppError).message).toBe('Nope')
  })

  it('treats an unreachable server as a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    const error = await failure()
    expect(isAppError(error, 'network')).toBe(true)
    expect((error as Error).message).toBe('offline')
  })

  it("doesn't mistake other errors for ours", () => {
    const lookalike = Object.assign(new Error('x'), { kind: 'auth' })
    expect(isAppError(lookalike)).toBe(false)
    expect(isAppError(new AppError('x', 'network'), 'auth')).toBe(false)
    expect(isAppError(new AppError('x'), 'unknown')).toBe(true)
  })
})

describe('withPolvoAuth', () => {
  it('retries once with a fresh token after an auth error', async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new AppError('expired', 'auth'))
      .mockResolvedValueOnce('data')
    await expect(withPolvoAuth(call)).resolves.toBe('data')
    expect(call.mock.calls).toEqual([['old'], ['new']])
    expect(token.clearPolvoTokenCache).toHaveBeenCalledOnce()
  })

  it("doesn't retry other errors", async () => {
    const error = new AppError('down', 'network')
    const call = vi.fn().mockRejectedValue(error)
    await expect(withPolvoAuth(call)).rejects.toBe(error)
    expect(call).toHaveBeenCalledOnce()
  })
})
