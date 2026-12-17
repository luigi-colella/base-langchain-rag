/**
 * Per-IP rate limits with `@nestjs/throttler` (docs/architecture.md#rate-limits): the `api`
 * throttler counts every `/api` request, the `uploads` throttler only the routes marked with
 * `@UploadLimited()`, which lead to embedding calls.
 */
import { type ExecutionContext, Injectable } from '@nestjs/common'
import { SkipThrottle, ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler'
import { Refusal } from './api-error.js'

export const API_THROTTLER = 'api'
export const UPLOADS_THROTTLER = 'uploads'

/** Count the requests of a controller against the `api` throttler only. */
export const ApiLimited = (): ClassDecorator & MethodDecorator => SkipThrottle({ [UPLOADS_THROTTLER]: true })

/** Count a route against the `uploads` throttler too. */
export const UploadLimited = (): ClassDecorator & MethodDecorator => SkipThrottle({ [UPLOADS_THROTTLER]: false })

/** Refuses with the API's own error body and `Retry-After` (FM-31). */
@Injectable()
export class ApiThrottlerGuard extends ThrottlerGuard {
  protected override throwThrottlingException(
    _context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    throw Refusal.rateLimited(Math.max(1, detail.timeToBlockExpire))
  }
}
