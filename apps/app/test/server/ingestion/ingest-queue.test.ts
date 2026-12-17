import { describe, expect, it } from 'vitest'
import { withTimeout } from '../../../src/server/ingestion/ingest-queue.js'

describe('withTimeout', () => {
  it('resolves with the work done in time', async () => {
    await expect(withTimeout(Promise.resolve(1), 1000, 'work')).resolves.toBe(1)
  })

  it('rejects once the time is up', async () => {
    await expect(withTimeout(new Promise(() => undefined), 1, 'work')).rejects.toThrow('work timed out after 1 ms')
  })
})
