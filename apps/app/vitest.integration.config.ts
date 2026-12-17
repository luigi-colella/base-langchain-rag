import { defineConfig } from 'vitest/config'

// Integration tests run against a real PostgreSQL with pgvector (testcontainers), apart from
// `npm test`: `npm run test:integration` (Docker needed, or TEST_POSTGRES_URL).
export default defineConfig({
  test: {
    name: 'integration',
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    setupFiles: ['test/server/setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
})
