import type { FakeApi } from '../support/fakeApi.ts'
import { aCitation, aDeletedCitation } from '../support/fakeThreads.ts'
import { answer, ask, expect, screenshot, test, unanswered } from './fixtures.ts'

const CONVERSATION = '20000000-0000-4000-8000-000000000001'
const QUESTION = 'When does the Lisbon office open?'

/** A stored Conversation, listed in the navigation, with these answered Questions. */
function conversation(api: FakeApi, turns: Parameters<FakeApi['threads']['seed']>[1], title = QUESTION) {
  api.conversations = [{ id: CONVERSATION, title, created_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:05:00Z' }]
  api.threads.seed(CONVERSATION, turns)
}

test('UI-40 a new conversation', async ({ page }) => {
  await page.goto('/chat')

  await expect(page.getByText('Ask a question about your documents', { exact: true })).toBeVisible()
  await screenshot(page, 'UI-40-new-conversation')
})

test('UI-41 an answer being generated', async ({ page, api }) => {
  api.threads.hold()
  await page.goto(`/chat/${CONVERSATION}`)

  await ask(page, QUESTION)

  await expect(page.getByText('Generating an answer')).toBeVisible()
  await screenshot(page, 'UI-41-answer-generating')
})

test('UI-42 an answer streamed, before its signals', async ({ page, api }) => {
  api.threads.hold('before-signals')
  api.threads.answerWith({ kind: 'answer', text: 'It opens at nine [1].', citations: [aCitation()] })
  await page.goto(`/chat/${CONVERSATION}`)

  await ask(page, QUESTION)

  await expect(answer(page).getByText('It opens at nine')).toBeVisible()
  await screenshot(page, 'UI-42-answer-streaming')
})

test('UI-43 a Supported answer with citations', async ({ page, api }) => {
  conversation(api, [
    {
      question: QUESTION,
      answer: 'The Lisbon office opens at nine [1] and closes at five [2].\n\nIt is closed on public holidays [1].',
      info: {
        citations: [
          aCitation({ marker: 1 }),
          aCitation({ marker: 2, title: 'Office calendar', heading_path: '', excerpt: 'It closes at five.' }),
        ],
      },
    },
  ])
  await page.goto(`/chat/${CONVERSATION}`)

  await expect(answer(page).getByText('Supported', { exact: true })).toBeVisible()
  await screenshot(page, 'UI-43-answer-supported')
})

test('UI-44 an Unsupported answer, a Not found answer and one without status', async ({ page, api }) => {
  conversation(api, [
    { question: 'When does the office open?', answer: 'Probably at nine.', info: { status: 'unsupported' } },
    {
      question: 'What is the capital of Atlantis?',
      answer: 'Not found in your documents.',
      info: { status: 'not_found', model_name: null },
    },
    { question: 'Who wrote the handbook?', answer: 'The operations team.', info: { status: null } },
  ])
  await page.goto(`/chat/${CONVERSATION}`)

  await expect(answer(page).getByText('The operations team.')).toBeVisible()
  await screenshot(page, 'UI-44-answer-statuses')
})

test('UI-45 the popover of a citation', async ({ page, api }) => {
  conversation(api, [{ question: QUESTION, answer: 'It opens at nine [1].', info: { citations: [aCitation()] } }])
  await page.goto(`/chat/${CONVERSATION}`)

  await page.getByRole('button', { name: '[1]' }).click()

  await expect(page.getByRole('link', { name: 'Open the passage in its document' })).toBeVisible()
  await screenshot(page, 'UI-45-citation-popover')
})

test('UI-46 an answer citing a deleted document, its citation open', async ({ page, api }) => {
  conversation(api, [{ question: QUESTION, answer: 'It opens at nine [1].', info: { citations: [aDeletedCitation()] } }])
  await page.goto(`/chat/${CONVERSATION}`)
  await expect(page.getByText('This answer cites a deleted document')).toBeVisible()

  await page.getByRole('button', { name: '[1]' }).click()

  await expect(page.getByText(/^This document was deleted on/)).toBeVisible()
  await screenshot(page, 'UI-46-answer-citing-deleted-document')
})

test('UI-47 a question that was not answered', async ({ page, api }) => {
  api.threads.answerWith({ kind: 'fail', error: 'The answer took too long. Please ask again.' })
  await page.goto(`/chat/${CONVERSATION}`)

  await ask(page, QUESTION)

  await expect(page.getByText('The question was not answered')).toBeVisible()
  await screenshot(page, 'UI-47-question-not-answered')
})

test('UI-48 a question that is too long', async ({ page }) => {
  await page.goto(`/chat/${CONVERSATION}`)

  await page.getByRole('textbox', { name: 'Question' }).fill('x'.repeat(2001))

  await expect(page.getByText('A question can be at most 2,000 characters long.')).toBeVisible()
  await screenshot(page, 'UI-48-question-too-long')
})

test('UI-49 Delete on a conversation', async ({ page, api }) => {
  conversation(api, [{ question: QUESTION, answer: 'At nine.' }])
  await page.goto(`/chat/${CONVERSATION}`)
  await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeVisible()

  await page.getByRole('button', { name: 'Delete', exact: true }).click()

  await expect(page.getByRole('dialog').getByText('Delete conversation?')).toBeVisible()
  await screenshot(page, 'UI-49-delete-conversation-dialog')
})

test('UI-50 a conversation deleted since its link was saved', async ({ page, api }) => {
  api.threads.seed(CONVERSATION, [{ question: QUESTION, answer: 'At nine.' }])
  api.threads.delete(CONVERSATION)
  await page.goto(`/chat/${CONVERSATION}`)

  await expect(page.getByRole('heading', { level: 1, name: 'Conversation deleted' })).toBeVisible()
  await screenshot(page, 'UI-50-conversation-deleted')
})

test('UI-51 the help panel of the chat', async ({ page }) => {
  await page.goto(`/chat/${CONVERSATION}`)

  await page.getByText('Info', { exact: true }).click()

  await expect(page.getByRole('complementary', { name: 'Help panel' }).getByRole('heading').first()).toBeVisible()
  await screenshot(page, 'UI-51-chat-help')
})

test('UI-52 a conversation loading', async ({ page, api }) => {
  conversation(api, [{ question: QUESTION, answer: 'At nine.' }])
  api.on('GET', /\/state$/, unanswered)
  api.on('POST', /\/state$/, unanswered)
  const loading = page.waitForRequest(/\/api\/threads\/[^/]+\/state$/)
  await page.goto(`/chat/${CONVERSATION}`)

  await loading
  // The request can leave before the first render: wait for the page itself, or the
  // screenshot can be blank.
  await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeVisible()
  await screenshot(page, 'UI-52-conversation-loading')
})
