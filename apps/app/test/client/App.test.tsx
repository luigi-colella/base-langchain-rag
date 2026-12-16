import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { App } from '../../src/client/App.tsx'

it('renders the placeholder of the client', () => {
  const { container } = render(<App />)
  expect(container.innerHTML).toBe('')
})
