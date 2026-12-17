import { describe, expect, it } from 'vitest'
import { confirmationMessage, prepareUpload } from '../../../src/server/documents/uploads.js'
import { fingerprint } from '../../../src/server/markdown/fingerprint.js'

async function rejection(text: string): Promise<string> {
  const error = (await prepareUpload('guide.md', 99, text).catch((caught: unknown) => caught)) as {
    code: string
    message: string
  }
  expect(error.code).toBe('unsupported_markdown')
  return error.message
}

describe('prepareUpload', () => {
  it('takes the Fingerprint and the front matter from the sanitized text', async () => {
    const text = '---\ntitle: Guide\n---\n# Guide\n\n<script>x</script>\n'
    const prepared = await prepareUpload('guide.md', 99, text)
    expect(prepared).toMatchObject({
      fileName: 'guide.md',
      sizeBytes: 99,
      text,
      sanitized: '---\ntitle: Guide\n---\n# Guide\n\n\n',
      fingerprint: fingerprint('---\ntitle: Guide\n---\n# Guide\n\n\n'),
      frontMatter: { body: '# Guide\n\n\n' },
      title: 'Guide',
      scripts: [{ start_line: 6, end_line: 6, closed: true }],
    })
  })

  it('refuses unsupported Markdown, naming the element and its line', async () => {
    expect(await rejection('# Guide\n\n| a |\n|---|\n')).toBe(
      'This file contains Markdown that is not supported yet: table (line 3). Remove or rewrite these parts and upload the file again.',
    )
  })

  it('counts lines in the uploaded file despite the front matter', async () => {
    expect(await rejection('---\ntitle: Guide\n---\n# Guide\n\n| a |\n|---|\n')).toContain('table (line 6)')
  })

  it.each([
    ['after a script block', '<script>\n1\n2\n</script>\n\n| a |\n|---|\n', 6],
    ['after an inline script', 'Intro <script>\n1\n</script> end.\n\n| a |\n|---|\n', 5],
    ['before a script', '| a |\n|---|\n\n<script>\n1\n</script>\n', 1],
    ['two scripts', '<script>a</script>\n\nText <script>\n1\n</script>.\n\n| a |\n|---|\n', 7],
  ])('counts lines in the uploaded file despite removed scripts: %s', async (_name, text, line) => {
    expect(await rejection(text)).toContain(`table (line ${String(line)})`)
  })
})

describe('confirmationMessage (docs/architecture.md#scripts)', () => {
  it('asks about one script on one line', () => {
    expect(confirmationMessage([{ start_line: 3, end_line: 3, closed: true }])).toBe(
      'This file contains 1 <script> element (line 3). It will be removed before upload. Continue?',
    )
  })

  it('asks about one script on several lines', () => {
    expect(confirmationMessage([{ start_line: 3, end_line: 5, closed: true }])).toMatch(
      /^This file contains 1 <script> element \(lines 3-5\)\./u,
    )
  })

  it('states how many lines an unclosed script removes', () => {
    const elements = [
      { start_line: 3, end_line: 5, closed: true },
      { start_line: 9, end_line: 9, closed: true },
      { start_line: 12, end_line: 53, closed: false },
      { start_line: 60, end_line: 60, closed: false },
    ]
    expect(confirmationMessage(elements)).toBe(
      'This file contains 4 <script> elements (lines 3-5, 9, 12-53, 60). They will be removed before upload. ' +
        'The <script> element at line 12 is not closed, so everything up to the end of its block will be removed: lines 12-53 (42 lines). ' +
        'The <script> element at line 60 is not closed, so everything up to the end of its block will be removed: line 60. ' +
        'Continue?',
    )
  })
})
