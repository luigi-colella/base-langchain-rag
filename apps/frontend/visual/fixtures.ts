import type { Page } from '@playwright/test'
import { expect, test as guarded } from '../playwright/guard.ts'
import { FakeApi } from '../tests/fakeApi.ts'
import { serveApp } from './server.ts'

/**
 * Screenshot tests (docs/development/testing.md#screenshot-tests): each test gets its own FakeApi, fills it
 * before opening a page, and may change it while the test runs, as the unit tests do. Each test
 * title starts with the ID of the state or flow of docs/functional/ui-states.md that it covers.
 */
export const test = guarded.extend<{ api: FakeApi }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern.
  api: async ({}, provide) => {
    await provide(new FakeApi())
  },
  baseURL: async ({ api }, provide) => {
    const server = await serveApp(api)
    await provide(server.url)
    await server.close()
    expect(server.unknownRoutes, 'api routes that the FakeApi does not answer').toEqual([])
  },
})

/** A request handler that never answers: the page stays in its loading state. */
export function unanswered(): Promise<Response> {
  return new Promise<Response>(() => undefined)
}

/** Ask `question` in the open Conversation. */
export async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Question' }).fill(question)
  await page.getByRole('button', { name: 'Send question' }).click()
}

/** The latest Answer of the open Conversation. */
export function answer(page: Page) {
  return page.getByRole('group', { name: 'Answer' }).last()
}

/** Compare the whole page with the baseline `name`. */
export async function screenshot(page: Page, name: string): Promise<void> {
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true })
}

export { expect }
