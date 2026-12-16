import { aDocument, refusal } from '../test/client/fakeApi.ts'
import { expect, screenshot, test, unanswered } from './fixtures.ts'

test('UI-10 the Library is empty', async ({ page }) => {
  await page.goto('/documents')
  await expect(page.getByText('No documents')).toBeVisible()

  await screenshot(page, 'UI-10-documents-empty')
})

test('UI-11 the Library lists a Document in every status', async ({ page, api }) => {
  api.documents = [
    aDocument({ title: 'Employee handbook', file_name: 'handbook.md', size_bytes: 1536 }),
    aDocument({ file_name: 'pending.md', status: 'pending', size_bytes: 300 }),
    aDocument({ file_name: 'processing.md', status: 'processing', size_bytes: 3 * 1024 * 1024 }),
    aDocument({ file_name: 'failed.md', status: 'failed', failure_reason: 'Gemini refused the text', retryable: true }),
    aDocument({ file_name: 'stuck.md', status: 'pending', retryable: true }),
  ]
  await page.goto('/documents')
  await expect(page.getByText('Employee handbook')).toBeVisible()

  await screenshot(page, 'UI-11-documents-every-status')
})

test('UI-12 the list is loading', async ({ page, api }) => {
  api.on('GET', /^\/api\/documents$/, unanswered)
  await page.goto('/documents')
  await expect(page.getByText('Loading documents')).toBeVisible()

  await screenshot(page, 'UI-12-documents-loading')
})

test('UI-13 the list could not be loaded', async ({ page, api }) => {
  api.on('GET', /^\/api\/documents$/, () => refusal(503, 'database_error', 'The request could not be completed.'))
  await page.goto('/documents')
  // The app retries a failed read three times, a few seconds apart, before it gives up.
  await expect(page.getByText('The documents could not be loaded')).toBeVisible({ timeout: 15_000 })

  await screenshot(page, 'UI-13-documents-not-loaded')
})

test('UI-14 the help panel is open', async ({ page }) => {
  await page.goto('/documents')
  await page.getByText('Info', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Updating a document' })).toBeVisible()

  await screenshot(page, 'UI-14-documents-help')
})

test('UI-15 the actions of a row, Retry disabled with its reason', async ({ page, api }) => {
  api.documents = [aDocument({ title: 'Employee handbook', file_name: 'handbook.md' })]
  await page.goto('/documents')
  await page.getByRole('button', { name: 'Actions for Employee handbook' }).click()
  await page.getByRole('menuitem', { name: 'Retry' }).hover()
  await expect(page.getByRole('tooltip')).toHaveText(/^Only failed documents/)

  await screenshot(page, 'UI-15-documents-row-actions')
})
