import { aDocument, refusal, type FakeApi } from '../support/fakeApi.ts'
import { expect, screenshot, test, unanswered } from './fixtures.ts'

const CHUNK = '30000000-0000-4000-8000-000000000001'
const CONTENT = '# Guide\n\nPress <b>Start</b> first.\n\n## Hours\n\nThe office opens at nine.\nIt closes at five.\n'
// Every supported Markdown element (docs/functional/documents.md#supported-markdown), raw HTML
// included.
const EVERY_ELEMENT = [
  '# Guide',
  '',
  'Press <b>Start</b> first. Read the *whole* guide before your **first day**, and keep `badge.pdf` at hand.',
  'Questions go to [the help desk](https://example.com/help).',
  '',
  '> New employees get a mentor for their first month.',
  '',
  '## Hours',
  '',
  'The office opens at nine.',
  'It closes at five.',
  '',
  '### What to bring',
  '',
  '- Your badge',
  '- A laptop',
  '',
  '1. Sign in at the front desk.',
  '2. Collect your keys.',
  '',
  '---',
  '',
  'Last reviewed in March.',
  '',
].join('\n')

/** Cites the paragraph under Hours. */
function citeHours(api: FakeApi, documentId: string) {
  const start = CONTENT.indexOf('The office')
  const end = CONTENT.indexOf('five.') + 'five.'.length
  api.passages.set(`${documentId}/${CHUNK}`, { chunk_id: CHUNK, heading_path: 'Guide › Hours', start, end })
}

function libraryWithGuide(api: FakeApi) {
  const document = aDocument({ title: 'Employee guide', file_name: 'guide.md' })
  api.documents = [document]
  api.contents.set(document.id, CONTENT)
  return document
}

test('UI-30 a Document with its details, front matter and text formatted', async ({ page, api }) => {
  const document = libraryWithGuide(api)
  api.frontMatter = { title: 'Employee guide', owner: 'Operations', tags: ['hr', 'policy'], reviewed: true }
  await page.goto(`/documents/${document.id}`)

  await expect(page.getByRole('heading', { name: 'Hours' })).toBeVisible()
  await screenshot(page, 'UI-30-document')
})

test('UI-35 a Document with its text as written, the cited passage highlighted', async ({ page, api, isMobile }) => {
  const document = libraryWithGuide(api)
  citeHours(api, document.id)
  await page.goto(`/documents/${document.id}?passage=${CHUNK}`)
  await expect(page.getByText('Cited passage')).toBeVisible()
  // In a narrow container the segmented control is a select.
  if (isMobile) {
    await page.getByRole('button', { name: 'View Formatted' }).click()
    await page.getByRole('option', { name: 'Raw' }).click()
  } else {
    await page.getByRole('button', { name: 'Raw' }).click()
  }

  await expect(page.getByText('## Hours')).toBeVisible()
  await screenshot(page, 'UI-35-document-raw')
})

test('UI-36 a Document with every supported Markdown element formatted', async ({ page, api }) => {
  const document = libraryWithGuide(api)
  api.contents.set(document.id, EVERY_ELEMENT)
  await page.goto(`/documents/${document.id}`)

  await expect(page.getByRole('heading', { name: 'What to bring' })).toBeVisible()
  await screenshot(page, 'UI-36-document-every-element')
})

test('UI-31 a Document with the cited passage highlighted in the text formatted', async ({ page, api }) => {
  const document = libraryWithGuide(api)
  citeHours(api, document.id)
  await page.goto(`/documents/${document.id}?passage=${CHUNK}`)

  await expect(page.getByText('Cited passage')).toBeVisible()
  await screenshot(page, 'UI-31-document-cited-passage')
})

test('UI-32 a Document whose cited passage cannot be found', async ({ page, api }) => {
  const document = libraryWithGuide(api)
  await page.goto(`/documents/${document.id}?passage=${CHUNK}`)

  await expect(page.getByText('The cited passage cannot be highlighted')).toBeVisible({ timeout: 15_000 })
  await screenshot(page, 'UI-32-document-passage-not-found')
})

test('UI-33 a Document that could not be loaded', async ({ page, api }) => {
  api.on('GET', /^\/api\/documents\/[^/]+$/, () =>
    refusal(404, 'document_not_found', 'This document does not exist. It may have been deleted.'),
  )
  await page.goto('/documents/30000000-0000-4000-8000-000000000009')

  // The app retries a failed read three times, a few seconds apart, before it gives up.
  await expect(page.getByText('The document could not be loaded')).toBeVisible({ timeout: 15_000 })
  await screenshot(page, 'UI-33-document-not-loaded')
})

test('UI-34 a Document loading', async ({ page, api }) => {
  api.on('GET', /^\/api\/documents\/[^/]+$/, unanswered)
  const loading = page.waitForRequest(/\/api\/documents\/[^/]+$/)
  await page.goto('/documents/30000000-0000-4000-8000-000000000009')

  await loading
  // The request can leave before the first render: wait for the page itself, or the
  // screenshot can be blank.
  await expect(page.getByRole('heading', { level: 1, name: 'Document' })).toBeVisible()
  await screenshot(page, 'UI-34-document-loading')
})
