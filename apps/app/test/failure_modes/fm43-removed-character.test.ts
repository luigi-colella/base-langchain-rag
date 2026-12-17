/**
 * FM-43: a file with a character that the splitter would remove is rejected
 * (docs/architecture.md#supported-markdown). The splitter removes every character that is not
 * printable: tabs, no-break and ideographic spaces, and invisible ones such as the joiners of
 * emoji sequences and of Persian or Indic text.
 */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it.each([
  ['tab', '\t', 'tab character U+0009'],
  ['no-break space', ' ', 'no-break space character U+00A0'],
  ['ideographic space', '　', 'ideographic space character U+3000'],
  ['zero width joiner', '‍', 'zero width joiner character U+200D'],
  ['non-joiner', '‌', 'zero width non-joiner character U+200C'],
])('names the character and its line: %s', async (_name, character, named) => {
  expect(await unsupportedMarkdownMessage(`# Notes\n\nIt is 10${character}km away.\n`)).toContain(`${named} (line 3)`)
})
