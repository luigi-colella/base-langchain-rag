/**
 * Gives each HTTP request an id, kept from a valid `X-Request-ID` header or generated, and
 * returns it in the response's `X-Request-ID` header.
 */
import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

export const REQUEST_ID_HEADER = 'X-Request-ID'

const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/

export function requestId(request: Request, response: Response, next: NextFunction): void {
  const incoming = request.get(REQUEST_ID_HEADER)
  const id = incoming !== undefined && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID()
  request.headers[REQUEST_ID_HEADER.toLowerCase()] = id
  response.setHeader(REQUEST_ID_HEADER, id)
  next()
}
