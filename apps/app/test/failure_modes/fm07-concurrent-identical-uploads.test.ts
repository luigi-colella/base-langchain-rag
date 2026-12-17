/**
 * FM-07: two identical uploads at the same time: exactly one is accepted. Both pass the duplicate
 * check before either inserts; the unique Fingerprint refuses the second insert, which is a
 * Duplicate. The same race against PostgreSQL is in `test/integration`.
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DocumentEntity } from '../../src/server/database/entities/document.entity.js'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const CONTENT = '# Same\n\nIdentical content.\n'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('accepts exactly one of two concurrent identical uploads', async () => {
  // Hold every insert until both uploads have passed the duplicate check.
  let checked = 0
  let release: () => void = () => undefined
  const bothChecked = new Promise<void>((resolve) => {
    release = resolve
  })
  library.database.beforeOperation = async (operation, entity) => {
    if (entity === DocumentEntity && operation === 'insert') {
      checked += 1
      if (checked === 2) {
        release()
      }
      await bothChecked
    }
  }
  const responses = await Promise.all([library.upload('first.md', CONTENT), library.upload('second.md', CONTENT)])
  expect(responses.map((response) => response.status).sort()).toEqual([201, 409])
  const rejected = responses.find((response) => response.status === 409)
  expect((rejected?.body as { code: string }).code).toBe('duplicate')
  const documents = (await library.get('/documents')).body as { id: string }[]
  expect(documents).toHaveLength(1)
  expect(library.queue.documentIds()).toEqual([documents[0]?.id])
})
