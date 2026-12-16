import { Module } from '@nestjs/common'
import { TerminusModule } from '@nestjs/terminus'
import { IngestionModule } from '../ingestion/ingestion.module.js'
import { HealthController } from './health.controller.js'
import { RedisHealthIndicator } from './redis.health.js'

@Module({
  imports: [TerminusModule.forRoot({ errorLogStyle: 'json' }), IngestionModule],
  controllers: [HealthController],
  providers: [RedisHealthIndicator],
})
export class HealthModule {}
