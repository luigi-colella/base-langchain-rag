import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChunkEntity } from '../../../src/server/database/entities/chunk.entity.js'
import { DocumentEntity } from '../../../src/server/database/entities/document.entity.js'
import { chunkId, vectorLiteral } from '../../../src/server/ingestion/indexer.js'
import { type LibraryApp, libraryApp, processorOf } from '../fakes/library-app.js'
import { insertDocument } from '../fakes/rows.js'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

describe('IngestionService', () => {
  it('indexes an uploaded Document', async () => {
    const { id } = (await library.upload('guide.md', '# Guide\n\nFirst part.\n\n## More\n\nSecond part.\n')).body as { id: string }
    expect(await library.ingestQueued()).toEqual([])
    expect(library.database.rows(DocumentEntity)[0]).toMatchObject({ status: 'indexed', ingest_attempts: 1 })
    const chunks = library.database.rows(ChunkEntity)
    expect(chunks.map((chunk) => [chunk.position, chunk.heading_path, chunk.content])).toEqual([
      [0, 'Guide', 'First part.'],
      [1, 'Guide › More', 'Second part.'],
    ])
    expect(chunks[0]?.id).toBe(chunkId(id, 0, 'First part.'))
    expect(chunks[0]?.embedding).toMatch(/^\[(-?\d+(\.\d+)?(e-?\d+)?,){767}-?\d+(\.\d+)?(e-?\d+)?\]$/u)
  })

  it('indexes a Document without text as no Chunk', async () => {
    insertDocument(library.database, { content: '# Only a heading\n' })
    await library.ingestion.ingest(String(library.database.rows(DocumentEntity)[0]?.id))
    expect(library.database.rows(DocumentEntity)[0]?.status).toBe('indexed')
    expect(library.database.rows(ChunkEntity)).toEqual([])
  })

  it.each(['indexed', 'failed'] as const)('skips a Document that is %s', async (status) => {
    const document = insertDocument(library.database, { status })
    await library.ingestion.ingest(document.id)
    expect(library.database.rows(DocumentEntity)[0]).toMatchObject({ status, ingest_attempts: 0 })
  })

  it('skips a Document that was deleted', async () => {
    await expect(library.ingestion.ingest('4f1c3b5e-2d6a-4c8b-9e7f-1a2b3c4d5e6f')).resolves.toBeUndefined()
  })

  it.each([
    ['deleted', (documents: DocumentEntity[]) => documents.splice(0)],
    ['retried', (documents: DocumentEntity[]) => Object.assign(documents[0] as object, { status: 'pending', ingest_attempts: 0 })],
    ['started again', (documents: DocumentEntity[]) => Object.assign(documents[0] as object, { ingest_attempts: 2 })],
  ])('does not overwrite a Document %s during indexing', async (_name, change) => {
    const document = insertDocument(library.database)
    // The first lookup starts the Document; the change happens before the finish looks again.
    let lookups = 0
    library.database.beforeOperation = (operation, entity) => {
      if (operation === 'find' && entity === DocumentEntity && ++lookups === 2) {
        change(library.database.rows(DocumentEntity))
      }
      return Promise.resolve()
    }
    await library.ingestion.ingest(document.id)
    expect(library.database.rows(ChunkEntity)).toEqual([])
    expect(library.database.rows(DocumentEntity)[0]?.status).not.toBe('indexed')
  })
})

describe('IngestProcessor', () => {
  it('runs the jobs with the configured concurrency', async () => {
    const config = { get: () => 3 }
    const processor = processorOf(library.ingestion, config)
    const worker = { concurrency: 1 }
    Object.assign(processor, { _worker: worker })
    processor.onApplicationBootstrap()
    expect(worker.concurrency).toBe(3)
    const ingest = vi.spyOn(library.ingestion, 'ingest').mockResolvedValue()
    await processor.process({ data: { document_id: 'abc' } } as never)
    expect(ingest).toHaveBeenCalledWith('abc')
  })
})

describe('chunkId', () => {
  it('is a version 5 UUID, the same for the same Chunk', () => {
    const id = chunkId('4f1c3b5e-2d6a-4c8b-9e7f-1a2b3c4d5e6f', 0, 'Text.')
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u)
    expect(chunkId('4f1c3b5e-2d6a-4c8b-9e7f-1a2b3c4d5e6f', 0, 'Text.')).toBe(id)
    expect(chunkId('4f1c3b5e-2d6a-4c8b-9e7f-1a2b3c4d5e6f', 1, 'Text.')).not.toBe(id)
  })
})

describe('vectorLiteral', () => {
  it('writes the text form of pgvector', () => {
    expect(vectorLiteral([0.5, -1, 2])).toBe('[0.5,-1,2]')
  })
})
