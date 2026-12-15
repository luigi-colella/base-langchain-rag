import { readFile, writeFile } from 'node:fs/promises'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from '../playwright/guard.ts'
import { Overlay } from './overlay.ts'

// The demo video of the README (demo/README.md). It drives the real app against a stack that
// answers with Gemini, so the Answers differ from one recording to the next: watch the result.

const DOCUMENTS = ['time-off.md', 'remote-work.md', 'expenses.md']
const QUESTION = 'Can I claim the cost of a coworking space when I work from home?'
const FOLLOW_UP = 'How long do I have to submit the receipt?'
const OUT_OF_SCOPE = "What was Acme Corp's revenue last year?"
const REPOSITORY = 'github.com/luigi-colella/base-langchain-rag'

/** Stretches of the recording that the render script speeds up, in seconds from its start. */
interface FastSegment {
  start: number
  end: number
  speed: number
}

/** Asking a Question, indexing and streaming take as long as Gemini needs. */
test.setTimeout(10 * 60_000)

test('demo', async ({ page, request }, testInfo) => {
  const startedAt = Date.now()
  const seconds = (): number => (Date.now() - startedAt) / 1000
  const fast: FastSegment[] = []
  /** Run `wait` and play it back `speed` times faster. */
  const fastForward = async (speed: number, wait: () => Promise<void>): Promise<void> => {
    const start = seconds()
    await wait()
    fast.push({ start, end: seconds(), speed })
  }

  await emptyLibrary(request)
  const overlay = await Overlay.install(page)
  const answer = (): ReturnType<Page['getByRole']> => page.getByRole('group', { name: 'Answer' }).last()

  // Title card, over the empty Library.
  await page.goto('/documents')
  await expect(page.getByText('No documents')).toBeVisible()
  await overlay.card(
    'base-langchain-rag',
    'Ask questions about your Markdown documents. Every answer cites its sources and says whether they support it.',
    'A reference RAG implementation with LangChain and LangGraph',
  )
  await page.waitForTimeout(4000)
  await overlay.hideCard()
  await page.waitForTimeout(600)

  // 1. Upload.
  await overlay.caption('Upload Markdown documents: a fictional company handbook')
  await page.waitForTimeout(1200)
  for (const name of DOCUMENTS) {
    const chooser = page.waitForEvent('filechooser')
    await overlay.click(page.getByRole('button', { name: 'Upload document' }))
    await (await chooser).setFiles({
      name,
      mimeType: 'text/markdown',
      buffer: await readFile(new URL(`documents/${name}`, import.meta.url)),
    })
    await page.waitForTimeout(700)
  }
  await overlay.caption('Each document is split, embedded and indexed in the background')
  await page.waitForTimeout(1500)
  await fastForward(6, async () => {
    await expect(page.getByText('Indexed', { exact: true })).toHaveCount(DOCUMENTS.length, { timeout: 120_000 })
  })
  await page.waitForTimeout(1500)

  // 2. A Question.
  await overlay.caption('Ask a question in plain English')
  await overlay.click(page.getByRole('navigation').getByRole('link', { name: 'New conversation' }))
  await expect(page.getByRole('heading', { level: 1, name: 'New conversation' })).toBeVisible()
  await overlay.type(page.getByRole('textbox', { name: 'Question' }), QUESTION)
  await overlay.click(page.getByRole('button', { name: 'Send question' }))
  await overlay.caption('The answer streams in, with numbered citations')
  await expect(answer().getByText('Supported', { exact: true })).toBeVisible({ timeout: 120_000 })
  await page.waitForTimeout(1000)
  await overlay.caption('Supported: every citation points to a passage retrieved from your documents')
  await overlay.moveTo(answer().getByText('Supported', { exact: true }))
  await page.waitForTimeout(3500)

  // 3. A citation, down to its passage.
  await overlay.caption('Check any citation: its document, headings and excerpt')
  await overlay.click(answer().getByRole('button', { name: /^\[\d+\]$/ }).first())
  await page.waitForTimeout(3000)
  await overlay.caption('Open the cited passage in its document')
  await overlay.click(page.getByRole('link', { name: 'Open the passage in its document' }))
  await expect(page.getByText('Cited passage')).toBeVisible()
  await overlay.moveTo(page.locator('mark').first())
  await page.waitForTimeout(3500)
  await overlay.click(page.getByRole('navigation').getByRole('link', { name: QUESTION }))
  await expect(answer().getByText('Supported', { exact: true })).toBeVisible()

  // 4. A follow-up Question.
  await overlay.caption('Follow-up questions use the earlier turns of the conversation')
  await overlay.type(page.getByRole('textbox', { name: 'Question' }), FOLLOW_UP)
  await overlay.click(page.getByRole('button', { name: 'Send question' }))
  await expect(answer().getByText('Supported', { exact: true })).toBeVisible({ timeout: 120_000 })
  await overlay.moveTo(answer())
  await page.waitForTimeout(4000)

  // 5. A Question the documents do not answer.
  await overlay.caption('No answer in your documents? It says so, instead of making one up')
  await overlay.type(page.getByRole('textbox', { name: 'Question' }), OUT_OF_SCOPE)
  await overlay.click(page.getByRole('button', { name: 'Send question' }))
  await expect(answer().getByText('Not found', { exact: true })).toBeVisible({ timeout: 120_000 })
  await overlay.moveTo(answer().getByText('Not found', { exact: true }))
  await page.waitForTimeout(3500)

  // 6. Deleting a cited Document.
  const conversation = page.url()
  await overlay.caption('Delete a document, and the answers that cite it say so')
  await overlay.click(page.getByRole('navigation').getByRole('link', { name: 'Documents' }))
  await overlay.click(page.getByRole('button', { name: 'Actions for Remote work guidelines' }))
  await overlay.click(page.getByRole('menuitem', { name: 'Delete' }))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/answers? cites? it/)).toBeVisible()
  await page.waitForTimeout(2500)
  await overlay.click(dialog.getByRole('button', { name: 'Delete', exact: true }))
  await expect(page.getByText('Remote work guidelines deleted')).toBeVisible()
  await page.waitForTimeout(1200)
  await overlay.click(page.getByRole('navigation').getByRole('link', { name: QUESTION }))
  expect(page.url()).toBe(conversation)
  const alert = page.getByText('This answer cites a deleted document').first()
  await expect(alert).toBeVisible()
  await overlay.moveTo(alert)
  await page.waitForTimeout(3000)
  await overlay.caption('Ask again, with the documents you have now')
  await overlay.click(page.getByRole('button', { name: 'Ask again with current documents' }).first())
  await expect(page.getByRole('button', { name: 'Send question' })).toBeEnabled({ timeout: 120_000 })
  await expect(answer().getByText(/^(Supported|Unsupported|Not found)$/)).toBeVisible()
  await overlay.moveTo(answer())
  await page.waitForTimeout(4000)

  // Closing card.
  await overlay.caption('')
  await overlay.card(
    'base-langchain-rag',
    'Two-step RAG with LangGraph · hybrid search on PostgreSQL + pgvector · Gemini · React + Cloudscape',
    REPOSITORY,
  )
  await page.waitForTimeout(5000)

  await writeFile(testInfo.outputPath('segments.json'), JSON.stringify(fast, null, 2))
})

/** The demo starts from an empty Library, without Conversations in the navigation. */
async function emptyLibrary(request: APIRequestContext): Promise<void> {
  const documents = (await (await request.get('/api/documents')).json()) as { id: string }[]
  expect(documents).toEqual([])
  const conversations = (await (await request.get('/api/conversations')).json()) as unknown[]
  expect(conversations).toEqual([])
}
