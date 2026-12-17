import { expect, test } from 'vitest'
import { ApiError } from '../../../src/client/api/client.ts'
import { json, refusal } from '../fakeApi.ts'
import { requestAnswered } from '../render.tsx'

test('returns the data and status of a success', async () => {
  await expect(requestAnswered(json([], 200))).resolves.toEqual({ data: [], status: 200 })
})

test("turns the api's refusal into an error with its code, message and Document", async () => {
  const document = { id: 'd1', title: 'Handbook', uploaded_at: '2026-12-06T09:41:00Z' }
  const error = await requestAnswered(refusal(409, 'duplicate', 'Same content as Handbook', document)).catch(
    (caught: unknown) => caught,
  )

  expect(error).toBeInstanceOf(ApiError)
  expect(error).toMatchObject({ status: 409, code: 'duplicate', message: 'Same content as Handbook', document })
})

test('keeps no Document when the refusal names none', async () => {
  const response = json({ code: 'rate_limited', message: 'Too many requests.' }, 429)

  await expect(requestAnswered(response)).rejects.toMatchObject({ code: 'rate_limited', document: null })
})
