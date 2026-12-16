import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm'

/**
 * A sequence of Questions and Answers. Deleting a Conversation removes its messages and keeps
 * this row as a tombstone, with `deleted_at` set and the title cleared
 * (docs/architecture.md#conversation-deletion).
 */
@Entity('conversations')
export class ConversationEntity {
  @PrimaryColumn('uuid')
  id!: string

  @Column('text')
  title!: string

  /* v8 ignore next 2 -- @preserve: the metadata of a global type is guarded by a typeof check that is always true */
  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date

  @Column('timestamptz', { nullable: true })
  deleted_at!: Date | null
}
