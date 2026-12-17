/**
 * PostgreSQL with pgvector and Redis for the integration tests: containers started by
 * Testcontainers, or the services named by TEST_POSTGRES_HOST, TEST_POSTGRES_PORT,
 * TEST_POSTGRES_USER, TEST_POSTGRES_PASSWORD, TEST_POSTGRES_DB, TEST_REDIS_HOST and
 * TEST_REDIS_PORT (all of them or none). Their databases are emptied by the tests.
 */
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql'
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis'
import type { TestProject } from 'vitest/node'

export const PGVECTOR_IMAGE = 'pgvector/pgvector:pg17'
export const REDIS_IMAGE = 'redis:7-alpine'

declare module 'vitest' {
  export interface ProvidedContext {
    services: Record<string, string>
  }
}

let postgres: StartedPostgreSqlContainer | undefined
let redis: StartedRedisContainer | undefined

export async function setup(project: TestProject): Promise<void> {
  const given = process.env.TEST_POSTGRES_HOST
  if (given !== undefined) {
    project.provide('services', {
      POSTGRES_HOST: given,
      POSTGRES_PORT: process.env.TEST_POSTGRES_PORT ?? '5432',
      POSTGRES_USER: process.env.TEST_POSTGRES_USER ?? 'postgres',
      POSTGRES_PASSWORD: process.env.TEST_POSTGRES_PASSWORD ?? 'postgres',
      POSTGRES_DB: process.env.TEST_POSTGRES_DB ?? 'postgres',
      REDIS_HOST: process.env.TEST_REDIS_HOST ?? 'localhost',
      REDIS_PORT: process.env.TEST_REDIS_PORT ?? '6379',
    })
    return
  }
  ;[postgres, redis] = await Promise.all([
    new PostgreSqlContainer(PGVECTOR_IMAGE).start(),
    new RedisContainer(REDIS_IMAGE).start(),
  ])
  project.provide('services', {
    POSTGRES_HOST: postgres.getHost(),
    POSTGRES_PORT: String(postgres.getPort()),
    POSTGRES_USER: postgres.getUsername(),
    POSTGRES_PASSWORD: postgres.getPassword(),
    POSTGRES_DB: postgres.getDatabase(),
    REDIS_HOST: redis.getHost(),
    REDIS_PORT: String(redis.getPort()),
  })
}

export async function teardown(): Promise<void> {
  await Promise.all([postgres?.stop(), redis?.stop()])
}
