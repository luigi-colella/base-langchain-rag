import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import type { FakeApi } from '../test/client/fakeApi.ts'

// One server per test: the client's production build from dist/client/, and the api answered by the test's own
// FakeApi, streams included (docs/development.md#screenshot-tests). Playwright's request routing
// cannot stream a response, and the chat page reads its Answers from a stream that stays open.

const DIST = join(import.meta.dirname, '..', 'dist', 'client')

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}

/** A file of the build; any other path is a route of the single-page app. */
async function staticFile(path: string): Promise<{ body: Buffer; type: string }> {
  const file = normalize(join(DIST, decodeURIComponent(path)))
  if (file.startsWith(DIST) && extname(file) !== '') {
    try {
      return { body: await readFile(file), type: TYPES[extname(file)] ?? 'application/octet-stream' }
    } catch {
      // Not in the build: the app's index answers, as the production server does.
    }
  }
  return { body: await readFile(join(DIST, 'index.html')), type: TYPES['.html'] ?? '' }
}

async function requestOf(incoming: IncomingMessage, origin: string, signal: AbortSignal): Promise<Request> {
  const chunks: Buffer[] = []
  for await (const chunk of incoming) {
    chunks.push(chunk as Buffer)
  }
  const headers = new Headers()
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (typeof value === 'string') {
      headers.set(name, value)
    }
  }
  const method = incoming.method ?? 'GET'
  return new Request(new URL(incoming.url ?? '/', origin), {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? null : Buffer.concat(chunks),
    signal,
  })
}

async function send(response: Response, outgoing: ServerResponse): Promise<void> {
  outgoing.writeHead(response.status, Object.fromEntries(response.headers))
  if (response.body === null) {
    outgoing.end()
    return
  }
  Readable.fromWeb(response.body as NodeReadableStream).pipe(outgoing)
  await new Promise((resolve) => outgoing.on('close', resolve))
}

export interface AppServer {
  url: string
  /** The api routes that the FakeApi does not know: a test must not call any. */
  unknownRoutes: string[]
  close: () => Promise<void>
}

/** Serve the build and `api` on a free port of this machine. */
export async function serveApp(api: FakeApi): Promise<AppServer> {
  const unknownRoutes: string[] = []
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      const path = new URL(incoming.url ?? '/', 'http://localhost').pathname
      if (!path.startsWith('/api/')) {
        const { body, type } = await staticFile(path)
        outgoing.writeHead(200, { 'content-type': type }).end(body)
        return
      }
      const aborted = new AbortController()
      outgoing.on('close', () => {
        aborted.abort()
      })
      const origin = `http://${incoming.headers.host ?? 'localhost'}`
      const response = await api.fetch(await requestOf(incoming, origin, aborted.signal))
      if (response.status === 404 && (await response.clone().text()) === '{"detail":"Not Found"}') {
        unknownRoutes.push(`${incoming.method ?? ''} ${path}`)
      }
      await send(response, outgoing)
    })()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${String(port)}`,
    unknownRoutes,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => {
          resolve()
        })
      }),
  }
}
