/**
 * The options of the Nest modules that connect to PostgreSQL and Redis, read from the validated
 * configuration.
 */
import type { QueueOptions } from 'bullmq'
import { createKeyv } from '@keyv/redis'
import { Logger } from '@nestjs/common'
import type { ConfigService } from '@nestjs/config'
import type { CacheModuleOptions } from '@nestjs/cache-manager'
import type { ThrottlerModuleOptions } from '@nestjs/throttler'
import type { Environment } from './config/environment.js'
import { parseRateLimit } from './config/rate-limit.js'
import { API_THROTTLER, UPLOADS_THROTTLER } from './common/throttling.js'

export type AppConfig = ConfigService<Environment, true>

const cacheLogger = new Logger('Cache')

function redis(config: AppConfig): { host: string; port: number } {
  return { host: config.get('REDIS_HOST', { infer: true }), port: config.get('REDIS_PORT', { infer: true }) }
}

/** The Redis connection of BullMQ. */
export function queueOptions(config: AppConfig): QueueOptions {
  return { connection: redis(config) }
}

/**
 * The cache on Redis, through Keyv: the Pending Uploads live there until they expire. While
 * Redis is unreachable, an operation fails within two seconds instead of waiting for the
 * connection, and Keyv reports the failure as an `error` event: it is logged, instead of stopping
 * the process (an `error` event nobody listens to is thrown), and the operation reads as a
 * missing entry or a dropped write.
 */
export function cacheOptions(config: AppConfig): CacheModuleOptions {
  const { host, port } = redis(config)
  const store = createKeyv({ url: `redis://${host}:${String(port)}`, disableOfflineQueue: true }, { connectionTimeout: 2000 })
  store.on('error', (error: unknown) => {
    cacheLogger.warn(`cache: ${String(error)}`)
  })
  return { stores: [store] }
}

/** The `api` and `uploads` throttlers (docs/architecture.md#rate-limits). */
export function throttlerOptions(config: AppConfig): ThrottlerModuleOptions {
  return {
    throttlers: [
      { name: API_THROTTLER, ...parseRateLimit(config.get('RATE_LIMIT_API', { infer: true })) },
      { name: UPLOADS_THROTTLER, ...parseRateLimit(config.get('RATE_LIMIT_UPLOADS', { infer: true })) },
    ],
    // One count per client address across the routes, not one per route (Nest's default).
    generateKey: (_context, tracker, throttlerName) => `${throttlerName}:${tracker}`,
    // The refusal carries `Retry-After` (ApiThrottlerGuard); no other rate limit header is sent.
    setHeaders: false,
  }
}
