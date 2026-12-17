import type { Page } from '@playwright/test'
import { expect, test as guarded } from '../playwright/guard.ts'
import { aDocument, FakeApi } from '../test/client/fakeApi.ts'
import { serveApp } from './server.ts'

/**
 * Screenshot tests (docs/development.md#screenshot-tests): each test gets its own FakeApi, fills it
 * before opening a page, and may change it while the test runs, as the unit tests do. Each test
 * title starts with the ID of the state or flow of docs/ui-states.md that it covers.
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

export const HANDBOOK = '# Handbook\n\nThe office opens at nine.\n'

/** A Library with one indexed Document, the handbook. */
export function libraryWithHandbook(api: FakeApi) {
  const document = aDocument({ title: 'Employee handbook', file_name: 'handbook.md' })
  api.documents = [document]
  api.contents.set(document.id, HANDBOOK)
  return document
}

/** List a Conversation in the navigation. */
export function listConversation(api: FakeApi, id: string, title: string): void {
  api.conversations = [{ id, title, created_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:05:00Z' }]
}

/** Compare the whole page with the baseline `name`. */
export async function screenshot(page: Page, name: string): Promise<void> {
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true })
}

export { expect }
