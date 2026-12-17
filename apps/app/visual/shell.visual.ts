import { aDocument } from '../test/client/fakeApi.ts'
import { expect, screenshot, test } from './fixtures.ts'

const CONVERSATIONS = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    title: 'When does the Lisbon office open?',
    created_at: '2026-12-06T09:00:00Z',
    updated_at: '2026-12-06T09:05:00Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    title: 'How many days of leave do new employees get?',
    created_at: '2026-12-05T15:00:00Z',
    updated_at: '2026-12-05T15:02:00Z',
  },
]

test('UI-01 a page that does not exist', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()

  await screenshot(page, 'UI-01-not-found')
})

test('UI-02 the navigation lists the conversations and highlights the current page', async ({ page, api }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'the navigation is closed on a mobile viewport: UI-03')
  api.conversations = CONVERSATIONS
  api.documents = [aDocument({ title: 'Employee handbook', file_name: 'handbook.md' })]
  await page.goto('/documents')
  await expect(page.getByRole('link', { name: CONVERSATIONS[1]?.title })).toBeVisible()

  await screenshot(page, 'UI-02-navigation')
})

test('UI-03 the navigation opened from the menu button', async ({ page, api }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the navigation is always open on a desktop viewport: UI-02')
  api.conversations = CONVERSATIONS
  await page.goto('/documents')
  await expect(page.getByText('No documents')).toBeVisible()

  await page.getByRole('button', { name: 'Open side navigation' }).click()
  await expect(page.getByRole('link', { name: CONVERSATIONS[1]?.title })).toBeVisible()

  await screenshot(page, 'UI-03-navigation-open')
})
