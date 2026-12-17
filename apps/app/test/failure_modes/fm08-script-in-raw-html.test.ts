/** FM-08: a `<script>` in raw HTML makes the upload a Pending Upload; confirming removes it. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const CONTENT = '# Widget\n\n<script>\nsteal(document.cookie)\n</script>\n\nUsage notes.\n'

interface Pending {
  id: string
  file_name: string
  replaces_document_id: string | null
  scripts: unknown[]
  message: string
}

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('waits for confirmation and stores nothing', async () => {
  const response = await library.upload('widget.md', CONTENT)
  expect(response.status).toBe(202)
  const pending = response.body as Pending
  expect(pending.file_name).toBe('widget.md')
  expect(pending.replaces_document_id).toBeNull()
  expect(pending.scripts).toEqual([{ start_line: 3, end_line: 5, closed: true }])
  expect(pending.message).toBe('This file contains 1 <script> element (lines 3-5). It will be removed before upload. Continue?')
  expect((await library.get('/documents')).body).toEqual([])
  expect(library.queue.added).toEqual([])
})

it('stores the Document without the script once confirmed', async () => {
  const pending = (await library.upload('widget.md', CONTENT)).body as Pending
  const confirmed = await library.post(`/pending-uploads/${pending.id}/confirm`)
  const { id } = confirmed.body as { id: string }
  const document = await library.get(`/documents/${id}`)
  const confirmedAgain = await library.post(`/pending-uploads/${pending.id}/confirm`)
  const uploadedAgain = await library.upload('widget-copy.md', CONTENT)
  expect(confirmed.status).toBe(201)
  expect((confirmed.body as { status: string }).status).toBe('pending')
  expect((document.body as { content: string }).content).toBe('# Widget\n\n\n\nUsage notes.\n')
  expect(library.queue.documentIds()).toEqual([id])
  expect(confirmedAgain.status).toBe(404)
  expect((confirmedAgain.body as { code: string }).code).toBe('pending_upload_not_found')
  // The sanitized content is a Duplicate.
  expect(uploadedAgain.status).toBe(409)
})

it('discards the Pending Upload once cancelled', async () => {
  const pending = (await library.upload('widget.md', CONTENT)).body as Pending
  const cancelled = await library.delete(`/pending-uploads/${pending.id}`)
  const cancelledAgain = await library.delete(`/pending-uploads/${pending.id}`)
  const confirmed = await library.post(`/pending-uploads/${pending.id}/confirm`)
  expect(cancelled.status).toBe(204)
  expect(cancelledAgain.status).toBe(404)
  expect(confirmed.status).toBe(404)
  expect((await library.get('/documents')).body).toEqual([])
})
