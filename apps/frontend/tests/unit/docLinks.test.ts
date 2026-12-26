import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { expect, test } from 'vitest'

// Rules are written once, in the documentation, and referred to by section
// (docs/development/documentation.md#documentation-of-decisions). These tests keep every reference pointing at
// a document and a heading that exist, so renaming a heading or moving a file fails here.

const ROOT = resolve(import.meta.dirname, '..', '..', '..', '..')
const SKIPPED = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', '__screenshots__'])
const TEXT = new Set(['.md', '.py', '.ts', '.tsx', '.js', '.yml', '.yaml', '.toml', '.sh', '.json'])
const NAMED = new Set(['Dockerfile', 'Caddyfile'])

/** The text files of the repository, as paths relative to its root. */
function files(dir = ROOT): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const hidden = entry.name.startsWith('.') && entry.name !== '.github'
      return hidden || SKIPPED.has(entry.name) ? [] : files(path)
    }
    return TEXT.has(extname(entry.name)) || NAMED.has(entry.name) ? [relative(ROOT, path)] : []
  })
}

/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces as hyphens. */
function anchor(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

/** The anchors of the headings of a Markdown file, outside code blocks. */
function anchors(file: string): Set<string> {
  const found = new Set<string>()
  let fenced = false
  for (const line of readFileSync(join(ROOT, file), 'utf8').split('\n')) {
    if (line.startsWith('```')) fenced = !fenced
    const heading = /^#{1,6} (.+)$/.exec(line)
    if (!fenced && heading) found.add(anchor(heading[1] ?? ''))
  }
  return found
}

/** Why a target (a path from the root, with an optional anchor) does not resolve, if it does not. */
function broken(target: string): string | undefined {
  const [path = '', fragment] = target.split('#')
  if (!existsSync(join(ROOT, path))) return 'no such file'
  if (fragment !== undefined && !anchors(path).has(fragment)) return 'no such heading'
  return undefined
}

test('every reference to a section of the documentation names a document and a heading that exist', () => {
  const problems = files().flatMap((file) =>
    Array.from(readFileSync(join(ROOT, file), 'utf8').matchAll(/\bdocs\/[\w./-]+\.md#[\w-]+/g), ([ref]) => {
      const why = broken(ref)
      return why ? [`${file}: ${ref} (${why})`] : []
    }).flat(),
  )

  expect(problems).toEqual([])
})

test('every relative link in a Markdown file points to a file, and a heading, that exist', () => {
  const problems = files()
    .filter((file) => file.endsWith('.md'))
    .flatMap((file) =>
      Array.from(readFileSync(join(ROOT, file), 'utf8').matchAll(/\]\(([^)\s]+)\)/g), ([, link = '']) => {
        if (/^[a-z]+:/.test(link)) return []
        const target = link.startsWith('#') ? `${file}${link}` : relative(ROOT, resolve(ROOT, dirname(file), link))
        const why = broken(target)
        return why ? [`${file}: ${link} (${why})`] : []
      }).flat(),
    )

  expect(problems).toEqual([])
})
