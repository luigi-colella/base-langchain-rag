/**
 * FM-33: a client following a run disconnects and reconnects with the id of the last event it
 * saw (`Last-Event-ID`): the stream resumes from the run's buffer, nothing missed, nothing twice.
 * Runs live in the process, so this holds for a reconnection to the same process.
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatEvent } from '../../src/server/chat/dto/chat-event.dto.js'
import { chatHarness, CONVERSATION_ID, streamedText, untilRunEnds } from '../support/chat-harness.js'
import { fakeGraph, ScriptedChatModel } from '../support/rag-fakes.js'

const REPLY = 'The office opens at 9:00 [1].'

describe('FM-33: streaming client disconnects and reconnects', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('resumes after the last event seen, missing nothing and repeating nothing', async () => {
    const model = new ScriptedChatModel([REPLY], { gated: true })
    harness = await chatHarness(fakeGraph(model))
    const seen: ChatEvent[] = []
    let received: () => void = () => undefined
    const firstToken = new Promise<void>((resolve) => (received = resolve))
    const first = (await harness.chat.events(CONVERSATION_ID, undefined)).subscribe((event) => {
      seen.push(event)
      received()
    })
    await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    await firstToken
    first.unsubscribe()
    expect(seen.map((event) => event.type)).toEqual(['token'])

    const resumed = untilRunEnds(await harness.chat.events(CONVERSATION_ID, seen.at(-1)?.id))
    model.open()
    const rest = await resumed

    const all = [...seen, ...rest]
    expect(new Set(all.map((event) => event.id)).size).toBe(all.length)
    expect(all.map((event) => event.id.split(':')[1])).toEqual(all.map((_event, index) => String(index)))
    expect(streamedText(all)).toBe(REPLY)
    expect(rest.at(-1)?.type).toBe('completed')
  })

  it('replays the whole run to a client that saw none of its events, also after it ended', async () => {
    harness = await chatHarness(fakeGraph(new ScriptedChatModel([REPLY])))
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    const events = await ended

    await expect(untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))).resolves.toEqual(events)
    await expect(untilRunEnds(await harness.chat.events(CONVERSATION_ID, 'other-run:3'))).resolves.toEqual(events)
    await expect(untilRunEnds(await harness.chat.events(CONVERSATION_ID, 'garbage'))).resolves.toEqual(events)
  })
})
