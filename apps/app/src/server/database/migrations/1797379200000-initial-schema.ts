import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * The schema: Documents, their Chunks (pgvector embedding and a generated `content_tsv` column
 * for full-text search), and Conversations with their messages and Citations.
 */
export class InitialSchema1797379200000 implements MigrationInterface {
  name = 'InitialSchema1797379200000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS vector`)
    await queryRunner.query(`
      CREATE TABLE documents (
        id uuid NOT NULL,
        file_name text NOT NULL,
        title text NOT NULL,
        content text NOT NULL,
        front_matter jsonb,
        size_bytes integer NOT NULL,
        fingerprint varchar(64) NOT NULL,
        fingerprint_version smallint NOT NULL,
        status varchar(10) NOT NULL DEFAULT 'pending',
        failure_reason text,
        ingest_attempts integer NOT NULL DEFAULT 0,
        status_changed_at timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_documents PRIMARY KEY (id),
        CONSTRAINT uq_documents_fingerprint UNIQUE (fingerprint),
        CONSTRAINT ck_documents_status CHECK (status IN ('pending', 'processing', 'indexed', 'failed')),
        CONSTRAINT ck_documents_failure_reason_iff_failed CHECK ((status = 'failed') = (failure_reason IS NOT NULL)),
        CONSTRAINT ck_documents_ingest_attempts_not_negative CHECK (ingest_attempts >= 0),
        CONSTRAINT ck_documents_size_bytes_positive CHECK (size_bytes > 0)
      )`)
    await queryRunner.query(`CREATE INDEX ix_documents_file_name ON documents (file_name)`)
    await queryRunner.query(`CREATE INDEX ix_documents_status ON documents (status)`)
    await queryRunner.query(`
      CREATE TABLE chunks (
        id uuid NOT NULL,
        document_id uuid NOT NULL,
        position integer NOT NULL,
        heading_path text NOT NULL,
        content text NOT NULL,
        embedding vector(768) NOT NULL,
        content_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
        CONSTRAINT pk_chunks PRIMARY KEY (id),
        CONSTRAINT uq_chunks_document_id_position UNIQUE (document_id, position),
        CONSTRAINT ck_chunks_position_not_negative CHECK (position >= 0),
        CONSTRAINT fk_chunks_document_id_documents FOREIGN KEY (document_id)
          REFERENCES documents (id) ON DELETE CASCADE
      )`)
    await queryRunner.query(
      `CREATE INDEX ix_chunks_embedding ON chunks USING hnsw (embedding vector_cosine_ops)`,
    )
    await queryRunner.query(`CREATE INDEX ix_chunks_content_tsv ON chunks USING gin (content_tsv)`)
    await queryRunner.query(`
      CREATE TABLE conversations (
        id uuid NOT NULL,
        title text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        CONSTRAINT pk_conversations PRIMARY KEY (id),
        CONSTRAINT ck_conversations_title_cleared_when_deleted CHECK (deleted_at IS NULL OR title = '')
      )`)
    await queryRunner.query(`
      CREATE TABLE messages (
        id uuid NOT NULL,
        conversation_id uuid NOT NULL,
        kind varchar(8) NOT NULL,
        content text NOT NULL,
        answer_status varchar(11),
        model_name text,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_messages PRIMARY KEY (id),
        CONSTRAINT ck_messages_kind CHECK (kind IN ('question', 'answer')),
        CONSTRAINT ck_messages_answer_status CHECK (answer_status IN ('supported', 'unsupported', 'not_found')),
        CONSTRAINT ck_messages_answer_status_iff_answer CHECK ((kind = 'answer') = (answer_status IS NOT NULL)),
        CONSTRAINT ck_messages_model_name_only_on_answer CHECK (kind = 'answer' OR model_name IS NULL),
        CONSTRAINT fk_messages_conversation_id_conversations FOREIGN KEY (conversation_id)
          REFERENCES conversations (id) ON DELETE CASCADE
      )`)
    await queryRunner.query(`CREATE INDEX ix_messages_conversation_id ON messages (conversation_id)`)
    await queryRunner.query(`
      CREATE TABLE citations (
        id uuid NOT NULL,
        message_id uuid NOT NULL,
        marker integer NOT NULL,
        document_id uuid,
        chunk_id uuid,
        excerpt text,
        heading_path text,
        document_deleted_at timestamptz,
        CONSTRAINT pk_citations PRIMARY KEY (id),
        CONSTRAINT uq_citations_message_id_marker UNIQUE (message_id, marker),
        CONSTRAINT ck_citations_marker_positive CHECK (marker >= 1),
        CONSTRAINT ck_citations_deleted_at_iff_document_cleared
          CHECK ((document_id IS NULL) = (document_deleted_at IS NOT NULL)),
        CONSTRAINT ck_citations_no_excerpt_of_deleted_document
          CHECK (document_id IS NOT NULL OR (excerpt IS NULL AND heading_path IS NULL)),
        CONSTRAINT fk_citations_message_id_messages FOREIGN KEY (message_id)
          REFERENCES messages (id) ON DELETE CASCADE,
        -- No ON DELETE action: deleting a Document whose Citations were not cleared fails.
        CONSTRAINT fk_citations_document_id_documents FOREIGN KEY (document_id) REFERENCES documents (id)
      )`)
    await queryRunner.query(`CREATE INDEX ix_citations_message_id ON citations (message_id)`)
    await queryRunner.query(`CREATE INDEX ix_citations_document_id ON citations (document_id)`)
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['citations', 'messages', 'conversations', 'chunks', 'documents']) {
      await queryRunner.query(`DROP TABLE ${table}`)
    }
  }
}
