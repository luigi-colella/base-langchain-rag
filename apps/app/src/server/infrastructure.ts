/**
 * The options of the Nest modules that connect to PostgreSQL and Redis, read from the validated
 * configuration.
 */
import type { QueueOptions } from 'bullmq'
import { createKeyv } from '@keyv/redis'
import type { ConfigService } from '@nestjs/config'
import type { CacheModuleOptions } from '@nestjs/cache-manager'
import type { ThrottlerModuleOptions } from '@nestjs/throttler'
import type { Environment } from './config/environment.js'
import { parseRateLimit } from './config/rate-limit.js'
import { API_THROTTLER, UPLOADS_THROTTLER } from './common/throttling.js'

export type AppConfig = ConfigService<Environment, true>

function redis(config: AppConfig): { host: string; port: number } {
  return { host: config.get('REDIS_HOST', { infer: true }), port: config.get('REDIS_PORT', { infer: true }) }
}

/** The Redis connection of BullMQ. */
export function queueOptions(config: AppConfig): QueueOptions {
  return { connection: redis(config) }
}

/** The cache on Redis, through Keyv: the Pending Uploads live there until they expire. */
export function cacheOptions(config: AppConfig): CacheModuleOptions {
  const { host, port } = redis(config)
  return { stores: [createKeyv(`redis://${host}:${String(port)}`)] }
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
