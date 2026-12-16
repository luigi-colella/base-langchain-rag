import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm'

/** Where a Document is in its life (glossary: Document Status). */
export const DOCUMENT_STATUSES = ['pending', 'processing', 'indexed', 'failed'] as const
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number]

/**
 * A Markdown file accepted into the Library, stored as sanitized text. The column defaults are
 * the migration's: a property left undefined is inserted as `DEFAULT`.
 */
@Entity('documents')
export class DocumentEntity {
  @PrimaryColumn('uuid')
  id!: string

  @Column('text')
  file_name!: string

  /** Front matter title, else the file name. */
  @Column('text')
  title!: string

  /** Sanitized text without the front matter. */
  @Column('text')
  content!: string

  @Column('jsonb', { nullable: true })
  front_matter!: Record<string, unknown> | null

  /** Size of the uploaded file. */
  @Column('integer')
  size_bytes!: number

  @Column('varchar', { length: 64, unique: true })
  fingerprint!: string

  @Column('smallint')
  fingerprint_version!: number

  @Column('varchar', { length: 10 })
  status!: DocumentStatus

  @Column('text', { nullable: true })
  failure_reason!: string | null

  @Column('integer')
  ingest_attempts!: number

  /* v8 ignore next 2 -- @preserve: the metadata of a global type is guarded by a typeof check that is always true */
  @Column('timestamptz')
  status_changed_at!: Date

  /* v8 ignore next 2 -- @preserve: the metadata of a global type is guarded by a typeof check that is always true */
  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date
}
