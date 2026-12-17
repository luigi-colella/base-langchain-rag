import { defineConfig } from 'vitest/config'

// Integration tests against PostgreSQL (pgvector) and Redis: `npm run test:integration`.
// Testcontainers starts both, unless TEST_POSTGRES_* and TEST_REDIS_* name running ones.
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
