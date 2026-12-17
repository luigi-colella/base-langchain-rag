/**
 * Answers every failed request with the error body `{code, message}` (docs/architecture.md#documents-api).
 */
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  PayloadTooLargeException,
} from '@nestjs/common'
import type { Response } from 'express'
import { TypeORMError } from 'typeorm'
import { ApiError, Refusal, uploadRejected } from './api-error.js'

const INTERNAL_ERROR_MESSAGE = 'The request failed. Please try again.'

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>()
    const error = this.toApiError(exception)
    if (response.headersSent) {
      // A stream already started (SSE): only closing it is left.
      response.end()
      return
    }
    if (error.retryAfter !== null) {
      response.setHeader('Retry-After', String(error.retryAfter))
    }
    response.status(error.getStatus()).json(error.body())
  }

  private toApiError(exception: unknown): ApiError {
    if (exception instanceof ApiError) {
      return exception
    }
    // Multer's file size limit (FM-02).
    if (exception instanceof PayloadTooLargeException) {
      return uploadRejected('TOO_LARGE')
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const name = (HttpStatus as unknown as Record<number, string | undefined>)[status]
      return new ApiError(status, (name ?? 'http_error').toLowerCase(), exception.message)
    }
    this.logger.error(exception)
    if (exception instanceof TypeORMError) {
      return Refusal.databaseError()
    }
    return new ApiError(HttpStatus.INTERNAL_SERVER_ERROR, 'internal_error', INTERNAL_ERROR_MESSAGE)
  }
}
