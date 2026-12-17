import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm'
import { DocumentEntity } from './document.entity.js'
import { MessageEntity } from './message.entity.js'

/**
 * A `[n]` marker of an Answer, pointing to a Chunk retrieved for its Question. Deleting a
 * Document clears `document_id`, `excerpt` and `heading_path` and sets `document_deleted_at` in
 * the same transaction (docs/architecture.md#document-lifecycle).
 */
@Entity('citations')
export class CitationEntity {
  @PrimaryColumn('uuid')
  id!: string

  @Column('uuid')
  message_id!: string

  @ManyToOne(() => MessageEntity, (message) => message.citations, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'message_id' })
  message?: Relation<MessageEntity>

  @Column('integer')
  marker!: number

  @Column('uuid', { nullable: true })
  document_id!: string | null

  @ManyToOne(() => DocumentEntity)
  @JoinColumn({ name: 'document_id' })
  document?: Relation<DocumentEntity> | null

  @Column('uuid', { nullable: true })
  chunk_id!: string | null

  @Column('text', { nullable: true })
  excerpt!: string | null

  @Column('text', { nullable: true })
  heading_path!: string | null

  @Column('timestamptz', { nullable: true })
  document_deleted_at!: Date | null
}
