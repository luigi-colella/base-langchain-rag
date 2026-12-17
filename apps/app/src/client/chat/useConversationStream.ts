import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { path, UNREACHABLE_MESSAGE, type AnswerInfo, type ChatEvents } from '../api/client.ts'
import { errorMessage } from '../format.ts'
import { askQuestion, CONVERSATIONS_KEY, getMessages, retryUnlessMissing } from './api.ts'

/** The Answer being written: its text so far, and its signals once they arrive. */
export interface LiveAnswer {
  text: string
  answer: AnswerInfo | null
}

/** A Question asked from this page: its run is known once the api accepts it. */
interface Asked {
  question: string
  runId: string | null
}

/** A Question that was not answered, and why: it stays on the page, as asked, but is not stored. */
interface Unanswered {
  question: string
  message: string
}

/**
 * A Conversation: its stored messages, and the Question being answered with its Answer streamed
 * from the Conversation's Server-Sent Events (docs/architecture.md#streaming). A page opened while
 * a Question is answered follows that run; the browser's `EventSource` reconnects with
 * `Last-Event-ID` by itself.
 */
export function useConversationStream(conversationId: string) {
  const queryClient = useQueryClient()
  const stored = useQuery({
    queryKey: [...CONVERSATIONS_KEY, conversationId, 'messages'],
    queryFn: () => getMessages(conversationId),
    retry: retryUnlessMissing,
  })
  const [asked, setAsked] = useState<Asked | null>(null)
  const [live, setLive] = useState<LiveAnswer | null>(null)
  const [unanswered, setUnanswered] = useState<Unanswered | null>(null)
  /** Runs followed to their end: a stored state read before the end may still name them. */
  const [ended, setEnded] = useState<readonly string[]>([])

  const activeRun = stored.data?.active_run ?? null
  const resumed = activeRun !== null && !ended.includes(activeRun.run_id) ? activeRun : null
  /** The Question being answered: asked here, or found running when the page opened. */
  const question = asked?.question ?? resumed?.question ?? null
  const runId = asked === null ? (resumed?.run_id ?? null) : asked.runId

  useEffect(() => {
    if (runId === null || question === null) {
      return undefined
    }
    const source = new EventSource(path`/api/conversations/${conversationId}/events`)
    /** End the run; a failed one keeps its Question on the page with the reason. */
    const end = async (message: string | null) => {
      source.close()
      // The run's end changes the stored messages, the Conversation's title and the list: the
      // Answer being written stays until the stored one is read.
      await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY })
      setEnded((runs) => [...runs, runId])
      setAsked(null)
      setLive(null)
      setUnanswered(message === null ? null : { question, message })
    }
    /**
     * Handle an event of the run. A new stream replays the latest run's events, which may be an
     * earlier run's, and replays the run after a reconnection: only this run's events count.
     */
    const on = <Type extends keyof ChatEvents>(type: Type, handle: (data: ChatEvents[Type]) => void) => {
      source.addEventListener(type, (event: Event) => {
        if (event instanceof MessageEvent) {
          const data = JSON.parse(String(event.data)) as ChatEvents[Type]
          if (data.run_id === runId) {
            handle(data)
          }
        } else if (source.readyState === EventSource.CLOSED) {
          // The EventSource's own `error`, without data: the api refused the stream or its
          // reconnection, as for a Conversation deleted meanwhile (FM-64).
          void end(UNREACHABLE_MESSAGE)
        }
      })
    }
    on('token', ({ text }) => {
      setLive((current) => ({ text: `${current?.text ?? ''}${text}`, answer: null }))
    })
    on('answer', (answer) => {
      setLive((current) => ({ text: current?.text ?? '', answer }))
    })
    // `completed` follows `stored` and adds nothing.
    on('stored', () => {
      void end(null)
    })
    // Also the type of the EventSource's own connection errors, handled above.
    on('error', ({ message }) => {
      void end(message)
    })
    return () => {
      source.close()
    }
  }, [runId, question, conversationId, queryClient])

  const ask = async (text: string) => {
    setUnanswered(null)
    setAsked({ question: text, runId: null })
    try {
      const accepted = await askQuestion(conversationId, text)
      setAsked({ question: text, runId: accepted.run_id })
    } catch (refused) {
      setAsked(null)
      setUnanswered({ question: text, message: errorMessage(refused) })
    }
    // The first Question creates the Conversation; a refused one may come from a Conversation
    // deleted in another tab: look again.
    void queryClient.invalidateQueries({ queryKey: [...CONVERSATIONS_KEY, conversationId], exact: true })
  }

  return { stored, question, live, unanswered, ask }
}
