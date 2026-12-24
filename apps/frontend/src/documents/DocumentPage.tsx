import Alert from '@cloudscape-design/components/alert'
import Box from '@cloudscape-design/components/box'
import Container from '@cloudscape-design/components/container'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import SegmentedControl from '@cloudscape-design/components/segmented-control'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Spinner from '@cloudscape-design/components/spinner'
import TextContent from '@cloudscape-design/components/text-content'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router'
import type { DocumentDetails, Passage } from '../api/client.ts'
import { errorMessage, formatDateTime, formatSize } from '../format.ts'
import { Shell } from '../layout/Shell.tsx'
import { useDocumentDetails, usePassage } from './api.ts'
import { highlightRuns, passageRange, type Range } from './highlight.ts'
import { FormattedText } from './markdown.tsx'
import { DocumentStatus } from './DocumentStatus.tsx'

/** The Document's text as written: Markdown and any HTML are shown as text, never rendered. */
function RawText({ content, range }: { content: string; range: Range | null }) {
  return (
    <Box>
      {highlightRuns(content, content, 0, range).map(({ text, highlighted }, index) => {
        // The line break stays in the text, for copying, after the <br> that shows it.
        const lines = text.split('\n').flatMap((line, lineIndex) => (lineIndex === 0 ? [line] : [<br key={lineIndex} />, `\n${line}`]))
        // Cloudscape has no component for highlighting a span of text, so a plain <mark> is an
        // exception to the Cloudscape-only rule, like <br> for a line break.
        return highlighted ? <mark key={index}>{lines}</mark> : <Fragment key={index}>{lines}</Fragment>
      })}
    </Box>
  )
}

type View = 'formatted' | 'raw'

/**
 * The Text container: the Document formatted or as written, the cited passage highlighted in
 * both. The choice lasts as long as the page shows this Document and passage.
 */
function DocumentText({ content, passage }: { content: string; passage: Passage | null }) {
  const [view, setView] = useState<View>('formatted')
  const range = useMemo(() => (passage === null ? null : passageRange(content, passage)), [content, passage])
  useEffect(() => {
    // The first <mark> of the page, the passage's while it has no other (FM-68); only when the
    // passage is shown, not when the view changes.
    document.querySelector('mark')?.scrollIntoView({ block: 'center' })
  }, [range])
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SegmentedControl
              label="View"
              selectedId={view}
              onChange={({ detail }) => {
                setView(detail.selectedId as View)
              }}
              options={[
                { id: 'formatted', text: 'Formatted' },
                { id: 'raw', text: 'Raw' },
              ]}
            />
          }
        >
          Text
        </Header>
      }
    >
      {view === 'formatted' ? (
        <TextContent>
          <FormattedText content={content} range={range} />
        </TextContent>
      ) : (
        <RawText content={content} range={range} />
      )}
    </Container>
  )
}

function frontMatterValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function Details({ document }: { document: DocumentDetails }) {
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={4}
        items={[
          { label: 'File name', value: document.file_name },
          { label: 'Status', value: <DocumentStatus document={document} /> },
          { label: 'Size', value: formatSize(document.size_bytes) },
          { label: 'Uploaded', value: formatDateTime(document.created_at) },
        ]}
      />
    </Container>
  )
}

function FrontMatter({ values }: { values: Record<string, unknown> }) {
  return (
    <Container
      header={
        <Header variant="h2" description="The YAML block at the top of the file. It is not searched by questions.">
          Front matter
        </Header>
      }
    >
      <KeyValuePairs
        columns={2}
        items={Object.entries(values).map(([key, value]) => ({ label: key, value: frontMatterValue(value) }))}
      />
    </Container>
  )
}

/** `/documents/:documentId`: a Document, with the passage `?passage=<chunk id>` highlighted. */
export function DocumentPage() {
  const documentId = String(useParams<'documentId'>().documentId)
  const [searchParams] = useSearchParams()
  const chunkId = searchParams.get('passage')
  const details = useDocumentDetails(documentId)
  const passage = usePassage(documentId, chunkId)

  let content: ReactNode
  if (details.isPending) {
    content = (
      <Box textAlign="center">
        <Spinner size="large" />
      </Box>
    )
  } else if (details.isError) {
    content = (
      <Alert type="error" header="The document could not be loaded">
        {errorMessage(details.error)}
      </Alert>
    )
  } else {
    const document = details.data
    content = (
      <SpaceBetween size="l">
        <Details document={document} />
        {document.front_matter !== null && <FrontMatter values={document.front_matter} />}
        {passage.isError && (
          <Alert type="warning" header="The cited passage cannot be highlighted">
            {errorMessage(passage.error)}
          </Alert>
        )}
        {passage.isSuccess && (
          <Alert type="info" header="Cited passage">
            The highlighted text is the passage an answer cited
            {passage.data.heading_path === '' ? '.' : `, under ${passage.data.heading_path}.`}
          </Alert>
        )}
        <DocumentText
          key={`${documentId}/${chunkId ?? ''}`}
          content={document.content}
          passage={passage.data ?? null}
        />
      </SpaceBetween>
    )
  }

  return (
    <Shell>
      <ContentLayout
        header={
          <Header variant="h1" description={details.data?.file_name}>
            {details.data?.title ?? 'Document'}
          </Header>
        }
      >
        {content}
      </ContentLayout>
    </Shell>
  )
}
