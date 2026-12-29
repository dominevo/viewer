import { expect, it, vi } from 'vitest'
import type { TicketRequest } from '../../../../src/live/page-ticket'
import { createTicketClient } from '../ticket-client'

function setup() {
  const asked: TicketRequest[] = []
  return { asked, client: createTicketClient((request) => void asked.push(request)) }
}

it('gives each question its own answer, whatever order they come in', async () => {
  const { asked, client } = setup()
  const first = client.ask('open')
  const second = client.ask('reconnect')
  expect(asked.map(({ reason }) => reason)).toEqual(['open', 'reconnect'])
  client.answer({ requestId: asked[1]?.requestId, ticket: 'two' })
  client.answer({ requestId: asked[0]?.requestId, refused: 'timeout' })
  await expect(second).resolves.toEqual({ ok: true, ticket: 'two' })
  await expect(first).resolves.toEqual({ ok: false, why: 'failed', detail: 'timeout' })
})

it.each([
  ['switched-off', 'switched-off'],
  ['restarting', 'failed'],
  ['NOT_FOUND', 'failed'],
  ['FORBIDDEN', 'forbidden'],
  ['INTERNAL_SERVER_ERROR', 'failed'],
  ['no-hub', 'failed'],
])('tells a switch from a missing right, and both from bad luck: %s', async (refused, why) => {
  const { asked, client } = setup()
  const answer = client.ask('open')
  client.answer({ requestId: asked[0]?.requestId, refused })
  await expect(answer).resolves.toEqual({ ok: false, why, detail: refused })
})

it('drops what nobody waits for: a second answer, an unknown one, and anything else', async () => {
  const { asked, client } = setup()
  const settled = vi.fn()
  void client.ask('open').then(settled)
  for (const raw of [null, 'x', {}, { requestId: 'other', ticket: 't' }]) client.answer(raw)
  await Promise.resolve()
  expect(settled).not.toHaveBeenCalled()
  client.answer({ requestId: asked[0]?.requestId, ticket: 'one' })
  client.answer({ requestId: asked[0]?.requestId, ticket: 'again' })
  await Promise.resolve()
  expect(settled.mock.calls).toEqual([[{ ok: true, ticket: 'one' }]])
})
