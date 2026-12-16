/**
 * `/healthz` (the process is alive) and `/readyz` (the database and Redis are usable), outside
 * the `/api` prefix and the rate limits (docs/architecture.md#health).
 */
import { Controller, Get, HttpStatus, Res, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { ApiExcludeController } from '@nestjs/swagger'
import { HealthCheck, type HealthCheckResult, HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus'
import { SkipThrottle } from '@nestjs/throttler'
import type { Response } from 'express'
import type { Environment } from '../config/environment.js'
import { RedisHealthIndicator } from './redis.health.js'

@ApiExcludeController()
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  @Get('healthz')
  healthz(): { status: 'ok' } {
    return { status: 'ok' }
  }

  /** 200 with every check `up`, else 503 naming the failed checks in `error` (FM-35). */
  @Get('readyz')
  @HealthCheck()
  async readyz(@Res({ passthrough: true }) response: Response): Promise<HealthCheckResult> {
    const timeout = this.config.get('READINESS_TIMEOUT_SECONDS', { infer: true }) * 1000
    try {
      return await this.health.check([
        () => this.database.pingCheck('database').withTimeout(timeout),
        () => this.redis.pingCheck('redis', timeout),
      ])
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) {
        throw error
      }
      response.status(HttpStatus.SERVICE_UNAVAILABLE)
      return error.getResponse() as HealthCheckResult
    }
  }
}
