/**
 * FM-11: confirming a Pending Upload after its one-hour expiry is rejected. The Pending Upload
 * lives in the cache with a one-hour TTL: once expired, the cache no longer has it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const CONTENT = '# Page\n\n<script>alert(1)</script>\n'

let library: LibraryApp

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  library = await libraryApp()
})

afterEach(async () => {
  vi.useRealTimers()
  await library.app.close()
})

it('rejects a confirmation after one hour and keeps nothing', async () => {
  const pending = (await library.upload('page.md', CONTENT)).body as { id: string; expires_at: string }
  expect(new Date(pending.expires_at).getTime()).toBe(Date.now() + 60 * 60 * 1000)
  vi.advanceTimersByTime(60 * 60 * 1000 + 1)
  const expired = await library.post(`/pending-uploads/${pending.id}/confirm`)
  expect(expired.status).toBe(410)
  expect(expired.body).toEqual({ code: 'pending_upload_expired', message: 'Upload expired, please upload again' })
  expect((await library.get('/documents')).body).toEqual([])
  expect(library.queue.added).toEqual([])
})

it('accepts a confirmation just before the expiry', async () => {
  const pending = (await library.upload('page.md', CONTENT)).body as { id: string }
  vi.advanceTimersByTime(60 * 60 * 1000 - 1000)
  expect((await library.post(`/pending-uploads/${pending.id}/confirm`)).status).toBe(201)
})

it('tells a late cancellation that the upload no longer exists', async () => {
  const pending = (await library.upload('page.md', CONTENT)).body as { id: string }
  vi.advanceTimersByTime(60 * 60 * 1000 + 1)
  const cancelled = await library.delete(`/pending-uploads/${pending.id}`)
  expect(cancelled.status).toBe(404)
  expect((cancelled.body as { code: string }).code).toBe('pending_upload_not_found')
})
