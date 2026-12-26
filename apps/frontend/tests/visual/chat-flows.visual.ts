import { aDocument } from '../support/fakeApi.ts'
import { aCitation, aDeletedCitation } from '../support/fakeThreads.ts'
import { answer, ask, expect, screenshot, test } from './fixtures.ts'

// Flows of the chat: a screenshot after every step (docs/functional/ui-states.md).

const CONVERSATION = '20000000-0000-4000-8000-000000000001'
const QUESTION = 'When does the Lisbon office open?'
const CHUNK = '30000000-0000-4000-8000-000000000001'

test('UT-11 a question is answered, and no other is sent meanwhile', async ({ page, api }) => {
  api.threads.hold()
  api.threads.answerWith({ kind: 'answer', text: 'It opens at nine [1].', citations: [aCitation()] })
  await page.goto(`/chat/${CONVERSATION}`)
  await expect(page.getByText('Ask a question about your documents', { exact: true })).toBeVisible()

  await ask(page, QUESTION)
  await page.getByRole('textbox', { name: 'Question' }).fill('And when does it close?')
  await expect(page.getByRole('button', { name: 'Send question' })).toBeDisabled()
  await screenshot(page, 'UT-11-1-generating')

  api.conversations = [{ id: CONVERSATION, title: QUESTION, created_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:05:00Z' }]
  api.threads.resume()
  await expect(answer(page).getByText('Supported', { exact: true })).toBeVisible()
  // Listed in the navigation, which a mobile viewport keeps closed.
  await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeVisible()
  await expect.poll(() => api.requests('GET', /^\/api\/conversations$/).length).toBeGreaterThan(1)
  await screenshot(page, 'UT-11-2-answered')
})

test('UT-12 a citation opens its passage in the Document, and Back returns to the answer', async ({ page, api }) => {
  const content = '# Handbook\n\n## Hours\n\nThe Lisbon office opens at nine.\n'
  const document = aDocument({ title: 'Employee handbook', file_name: 'handbook.md' })
  api.documents = [document]
  api.contents.set(document.id, content)
  const start = content.indexOf('The Lisbon')
  api.passages.set(`${document.id}/${CHUNK}`, {
    chunk_id: CHUNK,
    heading_path: 'Handbook › Hours',
    start,
    end: start + 'The Lisbon office opens at nine.'.length,
  })
  api.threads.seed(CONVERSATION, [
    {
      question: QUESTION,
      answer: 'It opens at nine [1].',
      info: { citations: [aCitation({ document_id: document.id, chunk_id: CHUNK })] },
    },
  ])
  await page.goto(`/chat/${CONVERSATION}`)

  await page.getByRole('button', { name: '[1]' }).click()
  await expect(page.getByRole('link', { name: 'Open the passage in its document' })).toBeVisible()
  await screenshot(page, 'UT-12-1-citation')

  await page.getByRole('link', { name: 'Open the passage in its document' }).click()
  await expect(page.getByText('Cited passage')).toBeVisible()
  await screenshot(page, 'UT-12-2-passage')

  await page.goBack()
  await expect(answer(page).getByText('Supported', { exact: true })).toBeVisible()
  await screenshot(page, 'UT-12-3-back')
})

test('UT-13 an answer citing a deleted document is asked again', async ({ page, api }) => {
  api.threads.seed(CONVERSATION, [
    { question: QUESTION, answer: 'It opens at nine [1].', info: { citations: [aDeletedCitation()] } },
  ])
  api.threads.answerWith({ kind: 'answer', text: 'Not found in your documents.', status: 'not_found', modelName: null })
  await page.goto(`/chat/${CONVERSATION}`)
  await expect(page.getByText('This answer cites a deleted document')).toBeVisible()
  await screenshot(page, 'UT-13-1-cites-deleted')

  await page.getByRole('button', { name: 'Ask again with current documents' }).click()
  await expect(answer(page).getByText('Not found', { exact: true })).toBeVisible()
  await screenshot(page, 'UT-13-2-asked-again')
})

test('UT-14 a conversation is deleted, and its old link says so', async ({ page, api }) => {
  api.conversations = [{ id: CONVERSATION, title: QUESTION, created_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:05:00Z' }]
  api.threads.seed(CONVERSATION, [{ question: QUESTION, answer: 'At nine.' }])
  await page.goto(`/chat/${CONVERSATION}`)
  await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeVisible()

  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Delete conversation?')).toBeVisible()
  await screenshot(page, 'UT-14-1-asked')

  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText(`${QUESTION} deleted`)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'New conversation' })).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('link', { name: QUESTION })).toHaveCount(0)
  await screenshot(page, 'UT-14-2-deleted')

  await page.goto(`/chat/${CONVERSATION}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Conversation deleted' })).toBeVisible()
  await screenshot(page, 'UT-14-3-old-link')
})

test('UT-15 a conversation is the same after a reload', async ({ page, api }) => {
  await page.goto(`/chat/${CONVERSATION}`)
  api.conversations = [{ id: CONVERSATION, title: QUESTION, created_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:05:00Z' }]

  await ask(page, QUESTION)
  await expect(answer(page).getByText('Supported', { exact: true })).toBeVisible()
  await screenshot(page, 'UT-15-1-answered')

  await page.reload()
  await expect(answer(page).getByText('Supported', { exact: true })).toBeVisible()
  await screenshot(page, 'UT-15-2-reloaded')
})

test('UT-16 the navigation opens on a mobile viewport, and closes after a link is followed', async ({ page, api }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the navigation is always open on a desktop viewport')
  api.conversations = [{ id: CONVERSATION, title: QUESTION, created_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:05:00Z' }]
  await page.goto(`/chat/${CONVERSATION}`)
  await expect(page.getByText('Ask a question about your documents', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Open side navigation' }).click()
  await expect(page.getByRole('link', { name: 'Documents' })).toBeVisible()
  await screenshot(page, 'UT-16-1-open')

  await page.getByRole('link', { name: 'Documents' }).click()
  await expect(page.getByText('No documents')).toBeVisible()
  await screenshot(page, 'UT-16-2-followed')
})
