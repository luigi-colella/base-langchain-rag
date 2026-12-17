import Avatar from '@cloudscape-design/chat-components/avatar'
import ChatBubble from '@cloudscape-design/chat-components/chat-bubble'
import Alert from '@cloudscape-design/components/alert'
import Box from '@cloudscape-design/components/box'
import Button from '@cloudscape-design/components/button'
import Container from '@cloudscape-design/components/container'
import ContentLayout from '@cloudscape-design/components/content-layout'
import FormField from '@cloudscape-design/components/form-field'
import Header from '@cloudscape-design/components/header'
import Link from '@cloudscape-design/components/link'
import PromptInput from '@cloudscape-design/components/prompt-input'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Spinner from '@cloudscape-design/components/spinner'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { AnswerInfo, StoredMessage } from '../api/client.ts'
import { errorMessage } from '../format.ts'
import { Shell } from '../layout/Shell.tsx'
import { useNotify } from '../notifications/context.ts'
import { NotFoundPage } from '../pages/NotFoundPage.tsx'
import { CONVERSATIONS_KEY, deleteConversation, isDeletedConversation, isUuid, useConversation } from './api.ts'
import { AnswerSignals } from './AnswerSignals.tsx'
import { AnswerText } from './AnswerText.tsx'
import { ChatHelp } from './ChatHelp.tsx'
import { DeleteConversationDialog } from './DeleteConversationDialog.tsx'
import { useConversationStream, type LiveAnswer } from './useConversationStream.ts'

/** Characters a Question may have (FM-53). */
const MAX_QUESTION_LENGTH = 2000

const NEW_CONVERSATION_TITLE = 'New conversation'

/**
 * `/chat/:conversationId`: one Conversation, its Answers streamed as Server-Sent Events
 * (docs/architecture.md#streaming).
 */
export function ConversationPage() {
  const { conversationId } = useParams<'conversationId'>()
  if (!isUuid(String(conversationId))) {
    return <NotFoundPage />
  }
  return <Conversation key={conversationId} conversationId={String(conversationId)} />
}

function QuestionBubble({ text }: { text: string }) {
  return (
    <ChatBubble type="outgoing" ariaLabel="Your question" avatar={<Avatar ariaLabel="You" iconName="user-profile" />}>
      {text}
    </ChatBubble>
  )
}

interface AnswerBubbleProps {
  text: string
  answer: AnswerInfo | null
  streaming: boolean
  askAgainDisabled: boolean
  /** Ask the Answer's Question again; not offered for the Answer being written. */
  onAskAgain?: () => void
}

/**
 * An Answer with its citations, its status and, if it cites a deleted Document, an alert
 * (docs/architecture.md#document-lifecycle).
 */
function AnswerBubble({ text, answer, streaming, askAgainDisabled, onAskAgain }: AnswerBubbleProps) {
  const citesDeleted = answer?.citations.some((citation) => citation.document_id === null) === true
  return (
    <ChatBubble
      type="incoming"
      ariaLabel="Answer"
      showLoadingBar={streaming}
      avatar={<Avatar color="gen-ai" iconName="gen-ai" ariaLabel="Assistant" loading={streaming} />}
    >
      <SpaceBetween size="s">
        <Box>
          <AnswerText text={text} citations={answer?.citations ?? []} />
        </Box>
        {answer !== null && <AnswerSignals answer={answer} />}
        {citesDeleted && (
          <Alert
            type="warning"
            header="This answer cites a deleted document"
            action={
              <Button onClick={onAskAgain} disabled={askAgainDisabled}>
                Ask again with current documents
              </Button>
            }
          >
            The document was deleted after this answer was written: the answer may rely on text that is no longer in
            your documents.
          </Alert>
        )}
      </SpaceBetween>
    </ChatBubble>
  )
}

function WaitingBubble() {
  return (
    <ChatBubble
      type="incoming"
      ariaLabel="Answer"
      showLoadingBar
      avatar={<Avatar color="gen-ai" iconName="gen-ai" ariaLabel="Assistant" loading />}
    >
      <Box color="text-status-inactive">Generating an answer</Box>
    </ChatBubble>
  )
}

interface TranscriptProps {
  messages: readonly StoredMessage[]
  /** The Question being answered or that was not answered, not stored. */
  question: string | null
  answering: boolean
  live: LiveAnswer | null
  onAsk: (question: string) => void
}

/** Every message of the Conversation; the last Answer streams while a Question is answered. */
function Transcript({ messages, question, answering, live, onAsk }: TranscriptProps) {
  const bubbles: ReactNode[] = []
  let asked = ''
  for (const message of messages) {
    if (message.kind === 'question') {
      asked = message.content
      bubbles.push(<QuestionBubble key={message.id} text={asked} />)
      continue
    }
    const again = asked
    bubbles.push(
      <AnswerBubble
        key={message.id}
        text={message.content}
        answer={message.answer}
        streaming={false}
        askAgainDisabled={answering}
        onAskAgain={() => {
          onAsk(again)
        }}
      />,
    )
  }
  if (question !== null) {
    bubbles.push(<QuestionBubble key="question" text={question} />)
  }
  if (answering) {
    bubbles.push(
      live === null ? (
        <WaitingBubble key="answer" />
      ) : (
        <AnswerBubble
          key="answer"
          text={live.text}
          answer={live.answer}
          streaming
          askAgainDisabled
        />
      ),
    )
  }
  return <SpaceBetween size="m">{bubbles}</SpaceBetween>
}

function EmptyConversation() {
  return (
    <Box textAlign="center" color="text-body-secondary" padding={{ vertical: 'xxl' }}>
      <Box variant="strong" color="inherit">
        Ask a question about your documents
      </Box>
      <Box variant="p" color="inherit">
        Answers use only your indexed documents, cite the passages they rely on and show how well those support them.
      </Box>
    </Box>
  )
}

interface QuestionInputProps {
  busy: boolean
  onAsk: (question: string) => void
}

function QuestionInput({ busy, onAsk }: QuestionInputProps) {
  const [question, setQuestion] = useState('')
  const tooLong = question.length > MAX_QUESTION_LENGTH
  const canAsk = !busy && !tooLong && question.trim() !== ''
  return (
    <FormField
      stretch
      label="Question"
      errorText={tooLong ? 'A question can be at most 2,000 characters long.' : undefined}
    >
      <PromptInput
        value={question}
        onChange={({ detail }) => {
          setQuestion(detail.value)
        }}
        onAction={() => {
          if (canAsk) {
            onAsk(question.trim())
            setQuestion('')
          }
        }}
        placeholder="Ask a question about your documents"
        actionButtonIconName="send"
        i18nStrings={{ actionButtonAriaLabel: 'Send question' }}
        disableActionButton={!canAsk}
        minRows={1}
        maxRows={8}
      />
    </FormField>
  )
}

/**
 * An old link, or a tab left open, to a Conversation deleted since
 * (docs/architecture.md#conversation-deletion).
 */
function DeletedConversation() {
  const navigate = useNavigate()
  return (
    <Shell>
      <ContentLayout header={<Header variant="h1">Conversation deleted</Header>}>
        <Container>
          <Box textAlign="center" color="text-body-secondary" padding={{ vertical: 'xxl' }}>
            <SpaceBetween size="m">
              <Box variant="p" color="inherit">
                This conversation was deleted. Its questions and answers no longer exist.
              </Box>
              <Button
                onClick={() => {
                  void navigate('/chat')
                }}
              >
                New conversation
              </Button>
            </SpaceBetween>
          </Box>
        </Container>
      </ContentLayout>
    </Shell>
  )
}

function Conversation({ conversationId }: { conversationId: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const notify = useNotify()
  const conversation = useConversation(conversationId)
  const [helpOpen, setHelpOpen] = useState(false)
  const [deleting, setDeleting] = useState<'confirm' | 'busy' | null>(null)
  const stream = useConversationStream(conversationId)
  const answering = stream.question !== null
  const question = stream.question ?? stream.unanswered?.question ?? null
  const title = conversation.data?.title ?? NEW_CONVERSATION_TITLE

  const ask = (question: string) => {
    void stream.ask(question)
  }

  /** Delete the Conversation, then start a new one; one deleted elsewhere is gone as well. */
  const remove = async () => {
    setDeleting('busy')
    try {
      await deleteConversation(conversationId)
      notify({ type: 'success', header: `${title} deleted` })
    } catch (error) {
      if (!isDeletedConversation(error)) {
        setDeleting(null)
        notify({ type: 'error', header: 'The conversation was not deleted', content: errorMessage(error) })
        return
      }
      notify({ type: 'info', header: 'This conversation was already deleted' })
    }
    queryClient.removeQueries({ queryKey: [...CONVERSATIONS_KEY, conversationId] })
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY, exact: true })
    void navigate('/chat')
  }

  if (isDeletedConversation(conversation.error) || isDeletedConversation(stream.stored.error)) {
    return <DeletedConversation />
  }

  let body: ReactNode
  if (stream.stored.isPending) {
    body = (
      <Box textAlign="center">
        <Spinner size="large" />
      </Box>
    )
  } else if (stream.stored.isError) {
    body = (
      <Alert type="error" header="The conversation could not be loaded">
        {errorMessage(stream.stored.error)}
      </Alert>
    )
  } else if (stream.stored.data.messages.length === 0 && question === null) {
    body = <EmptyConversation />
  } else {
    body = (
      <Transcript
        messages={stream.stored.data.messages}
        question={question}
        answering={answering}
        live={stream.live}
        onAsk={ask}
      />
    )
  }

  return (
    <Shell help={<ChatHelp />} helpOpen={helpOpen} onHelpChange={setHelpOpen}>
      <ContentLayout
        header={
          <Header
            variant="h1"
            info={
              <Link
                variant="info"
                onFollow={() => {
                  setHelpOpen(true)
                }}
              >
                Info
              </Link>
            }
            description="Questions search every indexed document. Each answer cites its sources."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={!conversation.isSuccess}
                  onClick={() => {
                    setDeleting('confirm')
                  }}
                >
                  Delete
                </Button>
                <Button
                  onClick={() => {
                    void navigate('/chat')
                  }}
                >
                  New conversation
                </Button>
              </SpaceBetween>
            }
          >
            {title}
          </Header>
        }
      >
        <Container footer={<QuestionInput busy={answering} onAsk={ask} />}>
          <SpaceBetween size="m">
            {body}
            {stream.unanswered !== null && (
              <Alert type="error" header="The question was not answered">
                {stream.unanswered.message}
              </Alert>
            )}
          </SpaceBetween>
        </Container>
        {deleting !== null && (
          <DeleteConversationDialog
            title={title}
            answering={answering}
            busy={deleting === 'busy'}
            onDelete={() => {
              void remove()
            }}
            onCancel={() => {
              setDeleting(null)
            }}
          />
        )}
      </ContentLayout>
    </Shell>
  )
}
