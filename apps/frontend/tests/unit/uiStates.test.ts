import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// docs/functional/ui-states.md lists every UI state and flow; each one has a screenshot test whose title
// starts with its ID (docs/development/testing.md#screenshot-tests). This test keeps the two in step.

const FRONTEND = join(import.meta.dirname, '..', '..')
const CATALOGUE = join(FRONTEND, '..', '..', 'docs', 'functional', 'ui-states.md')
const VISUAL = join(FRONTEND, 'tests', 'visual')

/** The IDs of the catalogue, with the test file each row names. */
function catalogued(): Map<string, string> {
  const rows = readFileSync(CATALOGUE, 'utf8').matchAll(/^\| (U[IT]-\d{2}) \|.*\| `apps\/frontend\/tests\/visual\/([^`]+)` \|$/gm)
  return new Map(Array.from(rows, ([, id = '', file = '']) => [id, file]))
}

/** The IDs that start the titles of the screenshot tests, with the file of each. */
function tested(): Map<string, string[]> {
  const ids = new Map<string, string[]>()
  for (const file of readdirSync(VISUAL).filter((name) => name.endsWith('.visual.ts'))) {
    for (const [, id = ''] of readFileSync(join(VISUAL, file), 'utf8').matchAll(/\btest\(\s*'(U[IT]-\d{2}) /g)) {
      ids.set(id, [...(ids.get(id) ?? []), file])
    }
  }
  return ids
}

test('every state and flow of the UI catalogue has one screenshot test, in the file its row names', () => {
  const tests = tested()

  const missing = [...catalogued()].filter(([id, file]) => tests.get(id)?.join() !== file)

  expect(missing.map(([id, file]) => `${id} in ${file}`)).toEqual([])
})

test('every screenshot test covers a state or a flow of the UI catalogue', () => {
  const ids = catalogued()

  expect([...tested().keys()].filter((id) => !ids.has(id))).toEqual([])
})
