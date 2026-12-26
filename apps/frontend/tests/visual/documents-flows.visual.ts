import type { Page } from '@playwright/test'
import { aDocument, type FakeApi } from '../support/fakeApi.ts'
import { expect, screenshot, test } from './fixtures.ts'

// Flows of the Documents page: a screenshot after every step (docs/functional/ui-states.md).

const HANDBOOK = '# Handbook\n\nThe office opens at nine.\n'

function libraryWithHandbook(api: FakeApi) {
  const document = aDocument({ title: 'Employee handbook', file_name: 'handbook.md' })
  api.documents = [document]
  api.contents.set(document.id, HANDBOOK)
  return document
}

async function openDocuments(page: Page): Promise<void> {
  await page.goto('/documents')
  await page.getByRole('heading', { level: 1, name: /Documents/ }).waitFor()
}

async function upload(page: Page, name: string, text: string): Promise<void> {
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
}

async function rowAction(page: Page, title: string, action: string): Promise<void> {
  await page.getByRole('button', { name: `Actions for ${title}` }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

function row(page: Page, text: string) {
  return page.getByRole('row').filter({ hasText: text })
}

test('UT-01 an uploaded file is listed, then indexed', async ({ page, api }) => {
  await openDocuments(page)

  await upload(page, 'guide.md', '# Guide\n\nPress Start first.\n')
  await expect(row(page, 'guide.md').getByText('Pending')).toBeVisible()
  await screenshot(page, 'UT-01-1-uploaded')

  const [uploaded] = api.documents
  Object.assign(uploaded ?? {}, { status: 'indexed' })
  await expect(row(page, 'guide.md').getByText('Indexed')).toBeVisible()
  await screenshot(page, 'UT-01-2-indexed')
})

test('UT-02 the scripts of an upload are removed after confirmation', async ({ page, api }) => {
  libraryWithHandbook(api)
  await openDocuments(page)

  await upload(page, 'notes.md', '# Notes\n\n<script>alert(1)</script>\n')
  const dialog = page.getByRole('dialog', { name: 'Remove scripts?' })
  await expect(dialog).toBeVisible()
  await screenshot(page, 'UT-02-1-asked')

  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('notes.md uploaded')).toBeVisible()
  await screenshot(page, 'UT-02-2-uploaded')
})

test('UT-03 an upload with scripts is dropped when the dialog is dismissed', async ({ page, api }) => {
  libraryWithHandbook(api)
  await openDocuments(page)

  await upload(page, 'notes.md', '# Notes\n\n<script>alert(1)</script>\n')
  await expect(page.getByRole('dialog', { name: 'Remove scripts?' })).toBeVisible()
  await screenshot(page, 'UT-03-1-asked')

  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(() => api.pendingUploads.size).toBe(0)
  await screenshot(page, 'UT-03-2-dropped')
})

test('UT-04 an upload with the name of a Document replaces it', async ({ page, api }) => {
  libraryWithHandbook(api)
  await openDocuments(page)

  await upload(page, 'handbook.md', '# Handbook 2027\n\nThe office opens at ten.\n')
  const dialog = page.getByRole('dialog', { name: 'Document already exists' })
  await expect(dialog).toBeVisible()
  await screenshot(page, 'UT-04-1-conflict')

  await dialog.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('handbook.md uploaded')).toBeVisible()
  await expect(page.getByText('Employee handbook')).toBeHidden()
  await screenshot(page, 'UT-04-2-replaced')
})

test('UT-05 an upload with the name of a Document is kept beside it', async ({ page, api }) => {
  libraryWithHandbook(api)
  await openDocuments(page)

  await upload(page, 'handbook.md', '# Handbook 2027\n\nThe office opens at ten.\n')
  const dialog = page.getByRole('dialog', { name: 'Document already exists' })
  await expect(dialog).toBeVisible()
  await screenshot(page, 'UT-05-1-conflict')

  await dialog.getByRole('button', { name: 'Keep both' }).click()
  await expect(page.getByText('handbook.md uploaded')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Documents (2)' })).toBeVisible()
  await screenshot(page, 'UT-05-2-kept-both')
})

test('UT-06 Replace on a row replaces the Document with a new file', async ({ page, api }) => {
  libraryWithHandbook(api)
  await openDocuments(page)

  await rowAction(page, 'Employee handbook', 'Replace')
  const dialog = page.getByRole('dialog', { name: 'Replace Employee handbook' })
  await expect(dialog.getByRole('button', { name: 'Replace' })).toBeDisabled()
  await screenshot(page, 'UT-06-1-asked')

  await dialog
    .locator('input[type="file"]')
    .setInputFiles({ name: 'handbook-2027.md', mimeType: 'text/markdown', buffer: Buffer.from('# Handbook 2027\n') })
  await expect(dialog.getByRole('button', { name: 'Replace' })).toBeEnabled()
  await screenshot(page, 'UT-06-2-file-chosen')

  await dialog.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('handbook-2027.md uploaded')).toBeVisible()
  await screenshot(page, 'UT-06-3-replaced')
})

test('UT-07 Delete on a row deletes the Document after confirmation', async ({ page, api }) => {
  libraryWithHandbook(api)
  await openDocuments(page)

  await rowAction(page, 'Employee handbook', 'Delete')
  await expect(page.getByText('0 answers cite it.')).toBeVisible()
  await screenshot(page, 'UT-07-1-asked')

  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('Employee handbook deleted')).toBeVisible()
  await expect(page.getByText('No documents')).toBeVisible()
  await screenshot(page, 'UT-07-2-deleted')
})

test('UT-08 Delete on a row keeps the Document when cancelled', async ({ page, api }) => {
  libraryWithHandbook(api)
  await openDocuments(page)

  await rowAction(page, 'Employee handbook', 'Delete')
  await expect(page.getByText('0 answers cite it.')).toBeVisible()
  await screenshot(page, 'UT-08-1-asked')

  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(row(page, 'Employee handbook')).toBeVisible()
  await screenshot(page, 'UT-08-2-kept')
})

test('UT-09 failed Documents are retried, one or all', async ({ page, api }) => {
  api.documents = [
    aDocument({ file_name: 'failed.md', status: 'failed', failure_reason: 'Gemini refused the text', retryable: true }),
    aDocument({ file_name: 'refused.md', status: 'failed', failure_reason: 'The quota is exhausted', retryable: true }),
  ]
  await openDocuments(page)
  await expect(row(page, 'failed.md').getByText('Failed', { exact: true })).toBeVisible()

  await rowAction(page, 'failed.md', 'Retry')
  await expect(page.getByText('failed.md is queued for indexing again')).toBeVisible()
  await screenshot(page, 'UT-09-1-one-retried')

  // The retried Document is in ingestion again: it stays Pending while the list is read again.
  await page.getByRole('button', { name: 'Retry all failed' }).click()
  await expect(page.getByText('1 document is queued for indexing again.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry all failed' })).toBeDisabled()
  await screenshot(page, 'UT-09-2-all-retried')
})

test('UT-10 the help panel opens from Info and closes', async ({ page }) => {
  await openDocuments(page)

  await page.getByText('Info', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Updating a document' })).toBeVisible()
  await screenshot(page, 'UT-10-1-open')

  await page.getByRole('button', { name: 'Close help panel' }).click()
  await expect(page.getByRole('heading', { name: 'Updating a document' })).toBeHidden()
  await screenshot(page, 'UT-10-2-closed')
})
