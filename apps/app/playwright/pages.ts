import type { Page } from '@playwright/test'

// What the screenshot and end-to-end tests do on a page, as a user does.

/** Choose a file in the Upload document button of the Documents page. */
export async function upload(page: Page, name: string, text: string): Promise<void> {
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
}

/** Choose an action in the menu of a Document's row. */
export async function rowAction(page: Page, title: string, action: string): Promise<void> {
  await page.getByRole('button', { name: `Actions for ${title}` }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

/** Ask `question` in the open Conversation. */
export async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Question' }).fill(question)
  await page.getByRole('button', { name: 'Send question' }).click()
}

/** The latest Answer of the open Conversation. */
export function lastAnswer(page: Page) {
  return page.getByRole('group', { name: 'Answer' }).last()
}
