import type { MessageEvent } from '@nestjs/common'
import { Subject } from 'rxjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KEEP_ALIVE_MS, withKeepAlive } from '../../../src/server/chat/chat.controller.js'
import type { ChatEvent } from '../../../src/server/chat/dto/chat-event.dto.js'

const completed: ChatEvent = { id: 'r:0', type: 'completed', data: { run_id: 'r' } }

describe('withKeepAlive', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends a keep-alive comment after every 15 seconds of silence', () => {
    const events = new Subject<ChatEvent>()
    const received: MessageEvent[] = []
    const subscription = withKeepAlive(events).subscribe((event) => received.push(event))

    vi.advanceTimersByTime(KEEP_ALIVE_MS - 1)
    expect(received).toEqual([])
    vi.advanceTimersByTime(1)
    expect(received).toEqual([{ comment: '' }])
    vi.advanceTimersByTime(KEEP_ALIVE_MS / 2)
    events.next(completed)
    vi.advanceTimersByTime(KEEP_ALIVE_MS - 1)
    expect(received).toEqual([{ comment: '' }, { id: 'r:0', type: 'completed', data: { run_id: 'r' } }])
    vi.advanceTimersByTime(KEEP_ALIVE_MS + 1)
    expect(received).toHaveLength(4)

    subscription.unsubscribe()
    vi.advanceTimersByTime(KEEP_ALIVE_MS * 3)
    expect(received).toHaveLength(4)
    expect(events.observed).toBe(false)
  })

  it('ends with its events, and fails with them', () => {
    const events = new Subject<ChatEvent>()
    const complete = vi.fn()
    withKeepAlive(events).subscribe({ complete })
    events.complete()
    expect(complete).toHaveBeenCalled()

    const failing = new Subject<ChatEvent>()
    const error = vi.fn()
    withKeepAlive(failing).subscribe({ error })
    failing.error(new Error('lost'))
    expect(error).toHaveBeenCalledWith(new Error('lost'))
    vi.advanceTimersByTime(KEEP_ALIVE_MS * 2)
  })
})
