/**
 * Writes the OpenAPI document to the path given as argument (`npm run generate:api`). The app is
 * created in preview mode with placeholder settings: nothing connects to PostgreSQL or Redis.
 */
import { writeFile } from 'node:fs/promises'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'

process.env.POSTGRES_PASSWORD = 'unused'
process.env.FAKE_AI_MODELS = 'true'

const [output] = process.argv.slice(2)
if (output === undefined) {
  throw new Error('usage: node dist/server/openapi.js <output.json>')
}
const { AppModule } = await import('./app.module.js')
const { configureApp } = await import('./app.setup.js')
const { createOpenApiDocument } = await import('./openapi/document.js')
const app = await NestFactory.create<NestExpressApplication>(AppModule, { preview: true, logger: false })
configureApp(app, 'loopback')
await writeFile(output, `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`)
await app.close()
