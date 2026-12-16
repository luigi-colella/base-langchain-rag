import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm'
import { DocumentEntity } from './document.entity.js'

/** Size of the Gemini embeddings (docs/architecture.md#models). */
export const EMBEDDING_DIMENSIONS = 768

/**
 * A passage of a Document with its embedding. The table also has `content_tsv`, a generated
 * column for full-text search, which only raw search queries read.
 */
@Entity('chunks')
export class ChunkEntity {
  @PrimaryColumn('uuid')
  id!: string

  @Column('uuid')
  document_id!: string

  @ManyToOne(() => DocumentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'document_id' })
  document?: Relation<DocumentEntity>

  /** Order of the Chunk in its Document, from 0. */
  @Column('integer')
  position!: number

  @Column('text')
  heading_path!: string

  @Column('text')
  content!: string

  @Column('vector', { length: EMBEDDING_DIMENSIONS })
  embedding!: string
}
