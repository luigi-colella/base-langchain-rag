import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, type Relation } from 'typeorm'
import { CitationEntity } from './citation.entity.js'
import { ConversationEntity } from './conversation.entity.js'

export const MESSAGE_KINDS = ['question', 'answer'] as const
export type MessageKind = (typeof MESSAGE_KINDS)[number]

/** The reliability signal of an Answer (docs/architecture.md#answer-status). */
export const ANSWER_STATUSES = ['supported', 'unsupported', 'not_found'] as const
export type AnswerStatus = (typeof ANSWER_STATUSES)[number]

/** A Question or an Answer in a Conversation. */
@Entity('messages')
export class MessageEntity {
  @PrimaryColumn('uuid')
  id!: string

  @Column('uuid')
  conversation_id!: string

  @ManyToOne(() => ConversationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversation_id' })
  conversation?: Relation<ConversationEntity>

  @Column('varchar', { length: 8 })
  kind!: MessageKind

  @Column('text')
  content!: string

  @Column('varchar', { length: 11, nullable: true })
  answer_status!: AnswerStatus | null

  @Column('text', { nullable: true })
  model_name!: string | null

  /* v8 ignore next 2 -- @preserve: the metadata of a global type is guarded by a typeof check that is always true */
  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date

  @OneToMany(() => CitationEntity, (citation) => citation.message)
  citations?: Relation<CitationEntity[]>
}
