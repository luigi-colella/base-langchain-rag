import { applyDecorators, type HttpStatus } from '@nestjs/common'
import { ApiResponse } from '@nestjs/swagger'
import { ErrorBody } from './error-body.dto.js'

/** Document the refusals a route can answer with, all with the error body. */
export const ApiErrors = (...statuses: HttpStatus[]): MethodDecorator & ClassDecorator =>
  applyDecorators(...statuses.map((status) => ApiResponse({ status, type: ErrorBody })))
