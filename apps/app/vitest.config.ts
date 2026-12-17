import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Tests format dates in one time zone, whatever the machine's.
process.env.TZ = 'UTC'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: ['test/server/**/*.test.ts', 'test/failure_modes/**/*.test.ts'],
          setupFiles: ['test/server/setup.ts'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'client',
          environment: 'jsdom',
          // The repository checks (documentation links) run here too: they read files only.
          include: ['test/client/**/*.test.{ts,tsx}', 'test/*.test.ts'],
          setupFiles: ['test/client/setup.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        // Bootstrap glue: started by the compose stack and the generate:api script.
        'src/server/main.ts',
        'src/server/openapi.ts',
        'src/client/main.tsx',
        // Generated.
        'src/client/api/schema.ts',
      ],
      reporter: ['text', 'html'],
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
})
