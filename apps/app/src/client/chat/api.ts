import { useQuery } from '@tanstack/react-query'
import {
  api,
  ApiError,
  send,
  type AcceptedQuestion,
  type ConversationMessages,
  type ConversationSummary,
} from '../api/client.ts'

export const CONVERSATIONS_KEY = ['conversations'] as const

export async function listConversations(): Promise<ConversationSummary[]> {
  return (await send(api.GET('/api/conversations'))).data
}

/** The most recently active Conversations. */
export function useConversations() {
  return useQuery({ queryKey: CONVERSATIONS_KEY, queryFn: listConversations })
}

export async function getConversation(conversationId: string): Promise<ConversationSummary> {
  const path = { conversation_id: conversationId }
  return (await send(api.GET('/api/conversations/{conversation_id}', { params: { path } }))).data
}

/** A Conversation's stored messages and the Question being answered; none before its first Question. */
export async function getMessages(conversationId: string): Promise<ConversationMessages> {
  const path = { conversation_id: conversationId }
  try {
    return (await send(api.GET('/api/conversations/{conversation_id}/messages', { params: { path } }))).data
  } catch (error) {
    if (error instanceof ApiError && error.code === 'conversation_not_found') {
      return { messages: [], active_run: null }
    }
    throw error
  }
}

/** Ask a Question; the first one creates the Conversation. Its Answer streams as the Conversation's events. */
export async function askQuestion(conversationId: string, question: string): Promise<AcceptedQuestion> {
  const path = { conversation_id: conversationId }
  return (await send(api.POST('/api/conversations/{conversation_id}/questions', { params: { path }, body: { question } })))
    .data
}

/**
 * Delete a Conversation; a Question being answered is stopped
 * (docs/architecture.md#conversation-deletion).
 */
export async function deleteConversation(conversationId: string): Promise<void> {
  const path = { conversation_id: conversationId }
  await send(api.DELETE('/api/conversations/{conversation_id}', { params: { path } }))
}

/**
 * Whether the api refused because the Conversation was deleted
 * (docs/architecture.md#conversation-deletion).
 */
export function isDeletedConversation(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'conversation_deleted'
}

/** Retry a failed read up to three times, unless the api answered that it is not found or deleted. */
export function retryUnlessMissing(failures: number, error: unknown): boolean {
  return !(error instanceof ApiError && error.status === 404) && failures < 3
}

/** A Conversation's title and dates: not found until its first Question, refused once deleted. */
export function useConversation(conversationId: string) {
  return useQuery({
    queryKey: [...CONVERSATIONS_KEY, conversationId],
    queryFn: () => getConversation(conversationId),
    retry: retryUnlessMissing,
  })
}

/** A random (version 4) UUID; `crypto.randomUUID` exists only on secure origins. */
export function newConversationId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte, index) => {
    // The version (4) and the variant (RFC 9562) bits.
    const marked = index === 6 ? (byte & 0x0f) | 0x40 : index === 8 ? (byte & 0x3f) | 0x80 : byte
    return marked.toString(16).padStart(2, '0')
  }).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID.test(value)
}
