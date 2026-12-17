// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toggleFavorite } from '@/api/sargo/actions/user'
import { useToggleFavorite } from '@/hooks/useToggleFavorite'
import { renderWithUser } from './renderWithUser'

vi.mock('@/api/sargo/actions/user', () => ({ toggleFavorite: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const request = vi.mocked(toggleFavorite)
const guincho = { id: 2, name: 'Guincho' }

const setup = () => {
  const { result } = renderWithUser({ favorites: [1] }, useToggleFavorite)
  return {
    result,
    toggle: () => act(() => result.current.hook.toggle(guincho)),
  }
}

describe('useToggleFavorite', () => {
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('takes the list and the message from what the server did', async () => {
    const { result, toggle } = setup()
    request.mockResolvedValueOnce({
      success: true,
      isFavorite: true,
      favorites: [1, 2],
    })
    await toggle()
    expect(result.current.shown.favorites).toEqual([1, 2])
    expect(toast.success).toHaveBeenLastCalledWith(
      'Guincho added to favorites',
      expect.anything()
    )

    request.mockResolvedValueOnce({
      success: true,
      isFavorite: false,
      favorites: [1],
    })
    await toggle()
    expect(result.current.shown.favorites).toEqual([1])
    expect(toast.success).toHaveBeenLastCalledWith(
      'Guincho removed from favorites',
      expect.anything()
    )
  })

  it('changes nothing when it fails, and can be tried again', async () => {
    const { result, toggle } = setup()
    request.mockResolvedValueOnce({ success: false, error: 'Sargo is down' })
    await toggle()
    request.mockRejectedValueOnce(new Error('offline'))
    await toggle()

    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ['Sargo is down'],
      ['Failed to update favorites'],
    ])
    expect(result.current.shown.favorites).toEqual([1])
    expect(result.current.hook.togglingId).toBeNull()
  })

  it('ignores a second press while the first is running', async () => {
    const { result } = setup()
    request.mockReturnValue(new Promise(() => {}))
    act(() => void result.current.hook.toggle(guincho))
    expect(result.current.hook.togglingId).toBe(2)
    act(() => void result.current.hook.toggle(guincho))
    expect(request).toHaveBeenCalledOnce()
  })
})
