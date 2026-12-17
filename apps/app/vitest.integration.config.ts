import { defineConfig } from 'vitest/config'

// Integration tests against PostgreSQL (pgvector) and Redis, apart from `npm test`:
// `npm run test:integration`. Testcontainers starts both (Docker needed), unless
// TEST_POSTGRES_* and TEST_REDIS_* name running ones (test/integration/services.ts).
export default defineConfig({
  test: {
    name: 'integration',
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    setupFiles: ['test/integration/setup.ts'],
    globalSetup: ['test/integration/services.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
})
