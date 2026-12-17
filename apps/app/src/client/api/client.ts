import type * as Api from '../../shared/api.ts'

// The api's bodies as the browser receives them (docs/architecture.md#shared-api-types).
export type DocumentSummary = Api.Serialized<Api.DocumentSummary>
export type DocumentDetails = Api.Serialized<Api.DocumentDetails>
export type DocumentStatus = Api.DocumentStatus
export type ExistingDocument = Api.Serialized<Api.ExistingDocument>
export type PendingUpload = Api.Serialized<Api.PendingUpload>
export type Passage = Api.Passage
export type RetriedDocuments = Api.RetriedDocuments
export type ConversationSummary = Api.Serialized<Api.ConversationSummary>
export type ConversationMessages = Api.Serialized<Api.ConversationMessages>
export type StoredMessage = Api.Serialized<Api.StoredMessage>
export type AnswerInfo = Api.Serialized<Api.AnswerInfo>
export type AnswerStatus = Api.AnswerStatus
export type Citation = Api.Serialized<Api.Citation>
export type AcceptedQuestion = Api.AcceptedQuestion

/** The bodies of the Server-Sent Events of a Conversation, by event type (docs/architecture.md#streaming). */
export type ChatEvents = Api.Serialized<Api.ChatEventData>

export const UNREACHABLE_MESSAGE = 'The service could not be reached. Check your connection and try again.'

/** The api refuses files over 5 MB itself; a reverse proxy may refuse larger bodies without an error body. */
export const TOO_LARGE_MESSAGE = 'File exceeds 5 MB'

/** A request the api refused or could not answer, with a message for the user. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly document: ExistingDocument | null

  constructor(status: number, code: string, message: string, document: ExistingDocument | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.document = document
  }
}

function isErrorBody(body: unknown): body is Api.Serialized<Api.ErrorBody> {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  const { code, message } = body as Record<string, unknown>
  return typeof code === 'string' && typeof message === 'string'
}

/** The body of a refusal, if it is JSON. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The api's refusal, or a generic error when the response is not one of its error bodies. */
function refusal(response: Response, body: unknown): ApiError {
  if (isErrorBody(body)) {
    return new ApiError(response.status, body.code, body.message, body.document ?? null)
  }
  if (response.status === 413) {
    return new ApiError(413, 'too_large', TOO_LARGE_MESSAGE)
  }
  return new ApiError(
    response.status,
    'unexpected_response',
    `The request failed (HTTP ${String(response.status)}). Please try again.`,
  )
}

/** A route's path with its parameters encoded: `` path`/api/documents/${documentId}` ``. */
export function path(parts: TemplateStringsArray, ...params: string[]): string {
  return String.raw({ raw: parts }, ...params.map(encodeURIComponent))
}

/** A JSON body, or a multipart form whose boundary the browser sets. */
function requestInit(method: string, body: object | undefined): RequestInit {
  if (body === undefined || body instanceof FormData) {
    return { method, body }
  }
  return { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
}

/** Call an api route: its JSON body and status on success, an `ApiError` otherwise. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T names the route's body (src/shared/api.ts).
export async function request<T = undefined>(
  method: 'GET' | 'POST' | 'DELETE',
  route: string,
  body?: object,
): Promise<{ data: T; status: number }> {
  let response: Response
  let text: string
  let data: unknown
  try {
    // The global fetch is looked up on every call, so that tests can replace it.
    response = await fetch(new URL(route, window.location.origin), requestInit(method, body))
    text = await response.text()
    data = response.ok && text !== '' ? JSON.parse(text) : undefined
  } catch {
    throw new ApiError(0, 'unreachable', UNREACHABLE_MESSAGE)
  }
  if (!response.ok) {
    throw refusal(response, parsed(text))
  }
  return { data: data as T, status: response.status }
}
