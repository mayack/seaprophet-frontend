// @vitest-environment jsdom
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useIsClient } from '@/hooks/useIsClient'

function Where(): React.JSX.Element {
  return <p>{useIsClient() ? 'browser' : 'server'}</p>
}

it('is false on the server', () => {
  expect(renderToString(<Where />)).toBe('<p>server</p>')
})

it('is true at once for a component mounted in the browser', () => {
  const { container } = render(<Where />)
  expect(container.innerHTML).toBe('<p>browser</p>')
})

it('turns true after hydrating, without a mismatch', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Where />)
  const onRecoverableError = vi.fn()
  await act(async () => {
    hydrateRoot(container, <Where />, { onRecoverableError })
  })
  expect(container.innerHTML).toBe('<p>browser</p>')
  expect(onRecoverableError).not.toHaveBeenCalled()
})
