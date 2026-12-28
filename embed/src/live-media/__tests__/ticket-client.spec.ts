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
  client.answer({ requestId: asked[0]?.requestId, refused: 'forbidden' })
  await expect(second).resolves.toEqual({ ok: true, ticket: 'two' })
  await expect(first).resolves.toEqual({ ok: false, detail: 'forbidden' })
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
