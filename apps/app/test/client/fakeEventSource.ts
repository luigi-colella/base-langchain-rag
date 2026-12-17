/**
 * The browser's `EventSource`, which jsdom lacks, over the global `fetch` (the fake api in tests):
 * it parses the Server-Sent Events of the response, dispatches each as a `MessageEvent` of its
 * type, and reconnects with `Last-Event-ID` when the stream ends. A response that is not a 200
 * stream closes it with an `error` event, as in a browser.
 */
export class FakeEventSource extends EventTarget {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  /** Every source opened, newest last. */
  static readonly opened: FakeEventSource[] = []

  readonly url: string
  readyState = FakeEventSource.CONNECTING
  private lastEventId = ''
  private readonly aborted = new AbortController()

  constructor(url: string | URL) {
    super()
    this.url = new URL(url, window.location.origin).href
    FakeEventSource.opened.push(this)
    void this.connect()
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED
    this.aborted.abort()
  }

  private fail(): void {
    this.dispatchEvent(new Event('error'))
  }

  private async connect(): Promise<void> {
    const headers = this.lastEventId === '' ? undefined : { 'last-event-id': this.lastEventId }
    let response: Response
    try {
      response = await fetch(this.url, { headers, signal: this.aborted.signal })
    } catch {
      if (this.readyState !== FakeEventSource.CLOSED) {
        // A network error: the browser tries again.
        this.fail()
        setTimeout(() => void this.connect(), 10)
      }
      return
    }
    if (!response.ok || response.body === null) {
      this.readyState = FakeEventSource.CLOSED
      this.fail()
      return
    }
    this.readyState = FakeEventSource.OPEN
    await this.read(response.body)
    if (this.readyState !== FakeEventSource.CLOSED) {
      // The server ended the stream: reconnect, as a browser does.
      this.readyState = FakeEventSource.CONNECTING
      this.fail()
      void this.connect()
    }
  }

  private async read(body: ReadableStream<Uint8Array>): Promise<void> {
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      for await (const chunk of body) {
        buffer += decoder.decode(chunk, { stream: true })
        let end = buffer.indexOf('\n\n')
        while (end !== -1) {
          this.dispatch(buffer.slice(0, end))
          buffer = buffer.slice(end + 2)
          end = buffer.indexOf('\n\n')
        }
      }
    } catch {
      // Closed by `close()`.
    }
  }

  private dispatch(block: string): void {
    const fields = new Map(
      block
        .split('\n')
        // Comments, such as keep-alives.
        .filter((line) => !line.startsWith(':'))
        .map((line) => {
          const colon = line.indexOf(':')
          return [line.slice(0, colon), line.slice(colon + 1).trimStart()] as const
        }),
    )
    this.lastEventId = fields.get('id') ?? this.lastEventId
    const data = fields.get('data')
    // A block without data, such as a keep-alive, is no event.
    if (data !== undefined && this.readyState !== FakeEventSource.CLOSED) {
      this.dispatchEvent(new MessageEvent(fields.get('event') ?? 'message', { data, lastEventId: this.lastEventId }))
    }
  }
}
