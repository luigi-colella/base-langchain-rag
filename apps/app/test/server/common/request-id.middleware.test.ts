import type { Request, Response } from 'express'
import { describe, expect, it, vi } from 'vitest'
import { requestId } from '../../../src/server/common/request-id.middleware.js'

function run(incoming: string | undefined) {
  const request = { headers: {}, get: () => incoming } as unknown as Request
  const response = { setHeader: vi.fn() }
  const next = vi.fn()
  requestId(request, response as unknown as Response, next)
  return { request, response, next }
}

describe('requestId', () => {
  it('keeps a valid X-Request-ID', () => {
    const { request, response, next } = run('abc-123_x.y')
    expect(response.setHeader).toHaveBeenCalledWith('X-Request-ID', 'abc-123_x.y')
    expect(request.headers['x-request-id']).toBe('abc-123_x.y')
    expect(next).toHaveBeenCalled()
  })

  it.each([undefined, '', 'has space', 'x'.repeat(65)])('generates an id instead of %j', (incoming) => {
    const { response } = run(incoming)
    const [[, id]] = response.setHeader.mock.calls as [[string, string]]
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(id).not.toBe(incoming)
  })
})
