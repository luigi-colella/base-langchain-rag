/** What every instance of the app needs besides its modules: in `main.ts`, the tests and the OpenAPI script. */
import { ValidationPipe } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Refusal } from './common/api-error.js'
import { ApiExceptionFilter } from './common/exception.filter.js'
import { requestId } from './common/request-id.middleware.js'
import { setUpOpenApi } from './openapi/document.js'

/** The global prefix of the application routes; the health routes stay at the root. */
export const API_PREFIX = 'api'

/** Express's `trust proxy`: `true` (or `*`), a number of hops, or addresses and subnets. */
export function trustProxy(value: string): boolean | number | string {
  if (value === 'true' || value === '*') {
    return true
  }
  return /^\d+$/.test(value) ? Number(value) : value
}

/**
 * A refused request body names its first problem, as `invalid_argument` (FM-53). The request
 * DTOs are flat: the first error has its constraints.
 */
const validationPipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  exceptionFactory: ([error]) => {
    const [message] = Object.values(error?.constraints as Record<string, string>)
    return Refusal.invalidArgument(String(message))
  },
})

export function configureApp(app: NestExpressApplication, trustedProxies: string): NestExpressApplication {
  app.use(requestId)
  app.disable('x-powered-by')
  app.set('trust proxy', trustProxy(trustedProxies))
  app.setGlobalPrefix(API_PREFIX, { exclude: ['healthz', 'readyz'] })
  app.useGlobalPipes(validationPipe)
  app.useGlobalFilters(new ApiExceptionFilter())
  app.enableShutdownHooks()
  setUpOpenApi(app)
  return app
}
