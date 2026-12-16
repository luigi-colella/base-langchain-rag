import { type ArgumentsHost, HttpException, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common'
import { QueryFailedError } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Refusal } from '../../../src/server/common/api-error.js'
import { ApiExceptionFilter } from '../../../src/server/common/exception.filter.js'

function fakeResponse(headersSent = false) {
  const response = {
    headersSent,
    status: vi.fn(),
    json: vi.fn(),
    setHeader: vi.fn(),
    end: vi.fn(),
  }
  response.status.mockReturnValue(response)
  return response
}

function hostOf(response: ReturnType<typeof fakeResponse>): ArgumentsHost {
  return { switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost
}

describe('ApiExceptionFilter', () => {
  const filter = new ApiExceptionFilter()

  let logError: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function answer(exception: unknown) {
    const response = fakeResponse()
    filter.catch(exception, hostOf(response))
    return response
  }

  it('answers a refusal with its status, code and message', () => {
    const response = answer(Refusal.documentNotFound())
    expect(response.status).toHaveBeenCalledWith(404)
    expect(response.json).toHaveBeenCalledWith({
      code: 'document_not_found',
      message: 'This document does not exist. It may have been deleted.',
    })
    expect(response.setHeader).not.toHaveBeenCalled()
  })

  it('names the other Document of a conflict', () => {
    const document = { id: 'a1', title: 'Guide', uploaded_at: new Date('2026-12-01T10:00:00Z') }
    const response = answer(Refusal.duplicate(document))
    expect(response.status).toHaveBeenCalledWith(409)
    expect(response.json).toHaveBeenCalledWith({
      code: 'duplicate',
      message: 'Same content as Guide, uploaded on 2026-12-01',
      document,
    })
  })

  it('sends Retry-After with a rate limit (FM-31)', () => {
    const response = answer(Refusal.rateLimited(30))
    expect(response.status).toHaveBeenCalledWith(429)
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '30')
    expect(response.json).toHaveBeenCalledWith({
      code: 'rate_limited',
      message: 'Too many requests. Please wait 30 seconds and try again.',
    })
    expect(answer(Refusal.rateLimited(1)).json).toHaveBeenCalledWith({
      code: 'rate_limited',
      message: 'Too many requests. Please wait 1 second and try again.',
    })
  })

  it('answers a file refused by multer as too large (FM-02)', () => {
    const response = answer(new PayloadTooLargeException('File too large'))
    expect(response.status).toHaveBeenCalledWith(413)
    expect(response.json).toHaveBeenCalledWith({ code: 'too_large', message: 'File exceeds 5 MB' })
  })

  it('names any other HTTP error after its status', () => {
    const response = answer(new NotFoundException('Cannot GET /api/nothing'))
    expect(response.status).toHaveBeenCalledWith(404)
    expect(response.json).toHaveBeenCalledWith({ code: 'not_found', message: 'Cannot GET /api/nothing' })
    expect(answer(new HttpException('Odd', 499)).json).toHaveBeenCalledWith({ code: 'http_error', message: 'Odd' })
  })

  it('answers a database error with database_error', () => {
    const response = answer(new QueryFailedError('SELECT 1', [], new Error('connection refused')))
    expect(response.status).toHaveBeenCalledWith(503)
    expect(response.json).toHaveBeenCalledWith({
      code: 'database_error',
      message: 'The request could not be completed and nothing was changed. Please try again.',
    })
  })

  it('answers any other error with internal_error, and logs it', () => {
    const error = new Error('boom')
    const response = answer(error)
    expect(response.status).toHaveBeenCalledWith(500)
    expect(response.json).toHaveBeenCalledWith({
      code: 'internal_error',
      message: 'The request failed. Please try again.',
    })
    expect(logError).toHaveBeenCalledWith(error)
  })

  it('only closes a response that already started, such as a stream', () => {
    const response = fakeResponse(true)
    filter.catch(new Error('late'), hostOf(response))
    expect(response.end).toHaveBeenCalled()
    expect(response.status).not.toHaveBeenCalled()
  })
})
