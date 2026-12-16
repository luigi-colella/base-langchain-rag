import { defineConfig } from 'vitest/config'

// Integration tests against real PostgreSQL and Redis, started by testcontainers (Docker needed):
// `npm run test:integration`. They are outside the coverage of `npm test`.
export default defineConfig({
  test: {
    name: 'integration',
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    setupFiles: ['test/server/setup.ts'],
    // Pulling and starting the containers takes longer than a unit test.
    testTimeout: 60_000,
    hookTimeout: 180_000,
    passWithNoTests: true,
  },
})
