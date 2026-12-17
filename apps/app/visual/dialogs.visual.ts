import type { Page } from '@playwright/test'
import { aDocument, refusal, type FakeApi } from '../test/client/fakeApi.ts'
import { expect, screenshot, test } from './fixtures.ts'

const HANDBOOK = '# Handbook\n\nThe office opens at nine.\n'

/** A Library with one indexed Document, the handbook. */
function libraryWithHandbook(api: FakeApi) {
  const document = aDocument({ title: 'Employee handbook', file_name: 'handbook.md' })
  api.documents = [document]
  api.contents.set(document.id, HANDBOOK)
  return document
}

/** Choose a file in the Upload document button of the Documents page. */
async function upload(page: Page, name: string, text: string): Promise<void> {
  await page.getByText('Employee handbook').waitFor()
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
}

async function rowAction(page: Page, action: string): Promise<void> {
  await page.getByRole('button', { name: 'Actions for Employee handbook' }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

test('UI-20 the scripts of an upload, before their removal', async ({ page, api }) => {
  libraryWithHandbook(api)
  await page.goto('/documents')

  await upload(page, 'notes.md', '# Notes\n\n<script>alert(1)</script>\n')

  await expect(page.getByRole('dialog', { name: 'Remove scripts?' })).toBeVisible()
  await screenshot(page, 'UI-20-scripts-dialog')
})

test('UI-21 an upload with the name of a Document', async ({ page, api }) => {
  libraryWithHandbook(api)
  await page.goto('/documents')

  await upload(page, 'handbook.md', '# Handbook 2027\n\nThe office opens at ten.\n')

  await expect(page.getByRole('dialog', { name: 'Document already exists' })).toBeVisible()
  await screenshot(page, 'UI-21-name-conflict-dialog')
})

test('UI-22 an upload with the content of a Document', async ({ page, api }) => {
  libraryWithHandbook(api)
  await page.goto('/documents')

  await upload(page, 'copy.md', HANDBOOK)

  await expect(page.getByRole('dialog', { name: 'Duplicate document' })).toBeVisible()
  await screenshot(page, 'UI-22-duplicate-dialog')
})

test('UI-23 Replace on a row, a new file chosen', async ({ page, api }) => {
  libraryWithHandbook(api)
  await page.goto('/documents')

  await rowAction(page, 'Replace')
  const dialog = page.getByRole('dialog', { name: 'Replace Employee handbook' })
  await dialog
    .locator('input[type="file"]')
    .setInputFiles({ name: 'handbook-2027.md', mimeType: 'text/markdown', buffer: Buffer.from('# Handbook 2027\n') })

  await expect(dialog.getByText('handbook-2027.md')).toBeVisible()
  await screenshot(page, 'UI-23-replace-dialog')
})

test('UI-24 Delete on a row, with the answers citing the Document', async ({ page, api }) => {
  const document = libraryWithHandbook(api)
  api.citingAnswers.set(document.id, 3)
  await page.goto('/documents')

  await rowAction(page, 'Delete')

  await expect(page.getByText(/^3 answers cite it/)).toBeVisible()
  await screenshot(page, 'UI-24-delete-dialog')
})

test('UI-25 Delete on a row, when the citing answers cannot be counted', async ({ page, api }) => {
  libraryWithHandbook(api)
  api.on('GET', /^\/api\/documents\/[^/]+$/, () => refusal(503, 'database_error', 'The request could not be completed.'))
  await page.goto('/documents')

  await rowAction(page, 'Delete')

  // The app retries a failed read three times, a few seconds apart, before it gives up.
  await expect(page.getByText('The number of citing answers could not be read')).toBeVisible({ timeout: 15_000 })
  await screenshot(page, 'UI-25-delete-dialog-without-count')
})

test('UI-26 an upload refused, with the reason', async ({ page, api }) => {
  libraryWithHandbook(api)
  api.on('POST', /^\/api\/documents$/, () =>
    refusal(
      422,
      'unsupported_markdown',
      'This file contains Markdown that is not supported yet: table (line 3). Remove or rewrite these parts and upload the file again.',
    ),
  )
  await page.goto('/documents')

  await upload(page, 'prices.md', '# Prices\n\n| Item | Price |\n| --- | --- |\n| Tea | 2 |\n')

  await expect(page.getByText('prices.md was not uploaded')).toBeVisible()
  await screenshot(page, 'UI-26-upload-refused')
})
