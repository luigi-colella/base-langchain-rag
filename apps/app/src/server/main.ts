import { ConsoleLogger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module.js'
import { configureApp } from './app.setup.js'
import type { Environment } from './config/environment.js'

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  logger: new ConsoleLogger({ json: true }),
})
const config = app.get<ConfigService<Environment, true>>(ConfigService)
configureApp(app, config.get('TRUST_PROXY', { infer: true }))
await app.listen(config.get('API_PORT', { infer: true }), config.get('API_HOST', { infer: true }))
