import { getQueueToken } from '@nestjs/bullmq'
import type { INestApplication } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { HealthIndicatorService, TerminusModule, TypeOrmHealthIndicator } from '@nestjs/terminus'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HealthController } from '../../../src/server/health/health.controller.js'
import { RedisHealthIndicator } from '../../../src/server/health/redis.health.js'
import { INGEST_QUEUE } from '../../../src/server/ingestion/ingestion.module.js'

/** An app with the health routes, PostgreSQL and Redis replaced by fakes. */
async function healthApp(database: () => Promise<void>, getJobCounts: () => Promise<unknown>) {
  const indicators = new HealthIndicatorService()
  const moduleRef = await Test.createTestingModule({
    imports: [
      TerminusModule.forRoot({ logger: false }),
      ConfigModule.forRoot({ ignoreEnvFile: true, load: [() => ({ READINESS_TIMEOUT_SECONDS: 0.05 })] }),
    ],
    controllers: [HealthController],
    providers: [
      RedisHealthIndicator,
      { provide: getQueueToken(INGEST_QUEUE), useValue: { getJobCounts } },
      {
        provide: TypeOrmHealthIndicator,
        useValue: { pingCheck: (key: string) => indicators.check(key).attempt(database) },
      },
    ],
  }).compile()
  const app = moduleRef.createNestApplication({ logger: false })
  await app.init()
  return app
}

describe('health', () => {
  let app: INestApplication | undefined

  afterEach(async () => {
    await app?.close()
  })

  it('/healthz answers while the process is alive', async () => {
    app = await healthApp(() => Promise.reject(new Error('down')), () => Promise.reject(new Error('down')))
    await request(app.getHttpServer() as App).get('/healthz').expect(200, { status: 'ok' })
  })

  it('/readyz is ready when the database and Redis answer', async () => {
    const getJobCounts = vi.fn(() => Promise.resolve({ wait: 0 }))
    app = await healthApp(() => Promise.resolve(), getJobCounts)
    const response = await request(app.getHttpServer() as App).get('/readyz').expect(200)
    expect(response.body).toMatchObject({
      status: 'ok',
      info: { database: { status: 'up' }, redis: { status: 'up' } },
    })
    expect(getJobCounts).toHaveBeenCalledWith('wait')
  })

  it('FM-35: /readyz answers 503 naming the database when it is unreachable', async () => {
    app = await healthApp(() => Promise.reject(new Error('connection refused')), () => Promise.resolve({}))
    const response = await request(app.getHttpServer() as App).get('/readyz').expect(503)
    expect(response.body).toMatchObject({
      status: 'error',
      error: { database: { status: 'down' } },
      info: { redis: { status: 'up' } },
    })
    await request(app.getHttpServer() as App).get('/healthz').expect(200)
  })

  it('/readyz answers 503 naming Redis when it does not answer in time', async () => {
    app = await healthApp(() => Promise.resolve(), () => new Promise(() => undefined))
    const response = await request(app.getHttpServer() as App).get('/readyz').expect(503)
    expect(response.body).toMatchObject({ status: 'error', error: { redis: { status: 'down' } } })
  })
})

describe('HealthController', () => {
  it('lets an unexpected error of the check through', async () => {
    const error = new Error('unexpected')
    const controller = new HealthController(
      { check: () => Promise.reject(error) } as never,
      {} as never,
      {} as never,
      { get: () => 1 } as never,
    )
    await expect(controller.readyz({} as never)).rejects.toBe(error)
  })
})
