/**
 * FM-16 and FM-17: Redis is unavailable when the Library queues an ingest job. The Document is
 * committed first; when the job cannot be added, the Document becomes `failed` (so Retry is
 * offered) and the user sees an error.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NOT_QUEUED_REASON } from '../../src/server/ingestion/failures.js'
import { PUBLISH_TIMEOUT_MS } from '../../src/server/ingestion/ingest-queue.js'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const NOT_QUEUED = { code: 'ingest_not_queued', message: 'The document could not be queued for indexing, please try again' }

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  vi.useRealTimers()
  await library.app.close()
})

it('refuses the upload and fails the Document when Redis refuses the job', async () => {
  library.queue.error = new Error('Connection is closed.')
  const uploaded = await library.upload('guide.md', '# Guide\n\nText.\n')
  expect(uploaded.status).toBe(503)
  expect(uploaded.body).toEqual(NOT_QUEUED)
  const [document] = (await library.get('/documents')).body as Record<string, unknown>[]
  expect(document).toMatchObject({ status: 'failed', failure_reason: NOT_QUEUED_REASON, retryable: true })
})

it('stops waiting for Redis after a timeout', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  library.queue.hang = true
  const uploaded = library.upload('guide.md', '# Guide\n\nText.\n').then((response) => response)
  await vi.waitFor(() => {
    expect(vi.getTimerCount()).toBeGreaterThan(0)
  })
  await vi.advanceTimersByTimeAsync(PUBLISH_TIMEOUT_MS)
  expect((await uploaded).status).toBe(503)
})

it('queues the Document again on Retry once Redis is back', async () => {
  library.queue.error = new Error('Connection is closed.')
  const uploaded = await library.upload('guide.md', '# Guide\n\nText.\n')
  const [document] = (await library.get('/documents')).body as { id: string }[]
  library.queue.error = null
  const retried = await library.post(`/documents/${String(document?.id)}/retry`)
  expect(uploaded.body).toEqual(NOT_QUEUED)
  expect(retried.status).toBe(200)
  expect((retried.body as { status: string }).status).toBe('pending')
  expect(library.queue.documentIds()).toEqual([document?.id])
})
