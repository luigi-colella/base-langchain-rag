import { ConfigService } from '@nestjs/config'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { describe, expect, it } from 'vitest'
import { CLIENT_ROOT } from '../../src/server/app.module.js'
import { trustProxy } from '../../src/server/app.setup.js'
import { validateEnvironment } from '../../src/server/config/environment.js'
import { databaseOptions, MIGRATIONS } from '../../src/server/database/database.options.js'
import { ENTITIES } from '../../src/server/database/entities/index.js'
import { cacheOptions, queueOptions, throttlerOptions, type AppConfig } from '../../src/server/infrastructure.js'

function configOf(variables: Record<string, string>): AppConfig {
  return new ConfigService(validateEnvironment(variables))
}

const config = configOf({
  POSTGRES_PASSWORD: 'secret',
  POSTGRES_HOST: 'db',
  REDIS_HOST: 'cache',
  REDIS_PORT: '6380',
  FAKE_AI_MODELS: 'true',
})

describe('AppModule', () => {
  it('wires every module, without connecting in preview mode', async () => {
    const { AppModule } = await import('../../src/server/app.module.js')
    const app = await NestFactory.create<NestExpressApplication>(AppModule, { preview: true, logger: false })
    await app.close()
  })

  it('serves the built client from dist/client', () => {
    expect(CLIENT_ROOT).toMatch(/[/\\]client$/)
  })
})

describe('module options', () => {
  it('connects to PostgreSQL and runs the migrations at start', () => {
    expect(databaseOptions(config)).toEqual({
      type: 'postgres',
      host: 'db',
      port: 5432,
      database: 'base_langchain_rag',
      username: 'base_langchain_rag',
      password: 'secret',
      entities: ENTITIES,
      migrations: MIGRATIONS,
      migrationsRun: true,
      synchronize: false,
    })
  })

  it('connects BullMQ and the cache to Redis', () => {
    expect(queueOptions(config)).toEqual({ connection: { host: 'cache', port: 6380 } })
    expect(cacheOptions(config).stores).toHaveLength(1)
  })

  it('names the api and uploads throttlers', () => {
    const options = throttlerOptions(config)
    expect(options).toMatchObject({
      throttlers: [
        { name: 'api', limit: 600, ttl: 60_000 },
        { name: 'uploads', limit: 30, ttl: 60_000 },
      ],
      setHeaders: false,
    })
    expect(options).toHaveProperty('generateKey')
  })
})

describe('trustProxy', () => {
  it.each([
    ['true', true],
    ['*', true],
    ['2', 2],
    ['loopback', 'loopback'],
    ['10.0.0.0/8, 127.0.0.1', '10.0.0.0/8, 127.0.0.1'],
  ])('reads %s', (value, expected) => {
    expect(trustProxy(value)).toBe(expected)
  })
})
