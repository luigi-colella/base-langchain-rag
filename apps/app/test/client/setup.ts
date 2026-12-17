import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { File as NodeFile } from 'node:buffer'
import { afterEach, vi } from 'vitest'
import { installConsoleGuard } from './consoleGuard.ts'

installConsoleGuard()

// Testing Library declares a React act environment only where test hooks are globals; Vitest's
// are not, so it is declared here, as React requires for act().
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// Vitest hands jsdom's files to Node's fetch as nameless, empty blobs. Tests use Node's File and
// FormData instead, as a browser uses its own; Node's FormData is not a global under jsdom, so it
// is taken from a form read by Node's Response.
const NodeFormData = (await new Response(new URLSearchParams()).formData()).constructor
Object.assign(globalThis, { File: NodeFile, FormData: NodeFormData })

// Under coverage, beside the server tests, a page can take more than Testing Library's default
// second to render: a slow machine must not fail a test.
configure({ asyncUtilTimeout: 10_000 })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
