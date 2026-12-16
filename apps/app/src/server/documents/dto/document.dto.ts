import { ApiProperty } from '@nestjs/swagger'
import { DOCUMENT_STATUSES, type DocumentStatus } from '../../database/entities/document.entity.js'

/** A Document as the Documents page lists it. */
export class DocumentSummary {
  id!: string
  file_name!: string
  title!: string
  @ApiProperty({ enum: DOCUMENT_STATUSES, enumName: 'DocumentStatus' })
  status!: DocumentStatus
  failure_reason!: string | null
  size_bytes!: number
  created_at!: Date
  status_changed_at!: Date
  /** Whether Retry is offered: the Document failed, or is stuck in ingestion. */
  retryable!: boolean
}

/** A Document with its text, its front matter and the number of Answers citing it. */
export class DocumentDetails extends DocumentSummary {
  content!: string
  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  front_matter!: Record<string, unknown> | null
  citing_answers!: number
}

/**
 * Where a cited Chunk lies in its Document's text, to highlight it. `start` and `end` count
 * Unicode code points of `content`: the passage is `content[start:end]`.
 */
export class Passage {
  chunk_id!: string
  heading_path!: string
  start!: number
  end!: number
}

/** The Documents queued again by Retry all failed. */
export class RetriedDocuments {
  document_ids!: string[]
}
