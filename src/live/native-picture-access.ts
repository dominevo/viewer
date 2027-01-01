/**
 * native-picture-access: how the native live picture gets a ticket, or a data channel at an http address
 * (planning#1794). The same helpers as the player page uses; neither ticket nor offer is ever logged.
 */
import type { System } from '@dominevo/sdk'

import type { LivePictureViewRef } from '../../modules/live-picture/src/index'
import { answerChannelRequest } from './answer-channel-request.js'
import { answerTicketRequest } from './answer-ticket-request.js'
import { CHANNEL_REQUEST_MESSAGE } from './page-channel.js'
import { TICKET_REQUEST_MESSAGE, type TicketAnswer, type TicketRequestReason } from './page-ticket.js'

type Hub = Pick<System, 'trpcClient'> | null
export type PictureView = Pick<LivePictureViewRef, 'handTicket' | 'handChannelAnswer'>

const ask = async (requestId: string, reason: TicketRequestReason, hub: Hub): Promise<TicketAnswer> => {
  let answered: TicketAnswer = { requestId, refused: 'failed' }
  await answerTicketRequest({ type: TICKET_REQUEST_MESSAGE, requestId, reason }, hub, (answer) => {
    answered = answer
  })
  return answered
}

/** @returns the word the hub refused the ticket with, or `null`. */
export async function handPictureTicket(id: number, reason: TicketRequestReason, hub: Hub, view: PictureView): Promise<string | null> {
  const answer = await ask(String(id), reason, hub)
  await view.handTicket(id, 'ticket' in answer ? answer.ticket : null)
  return 'refused' in answer ? answer.refused : null
}

/** @returns the word the hub refused with, or `null`. */
export async function handPictureChannel(
  id: number,
  offer: string,
  reason: TicketRequestReason,
  hub: Hub,
  view: PictureView,
): Promise<string | null> {
  const requestId = String(id)
  const answer = await ask(requestId, reason, hub)
  if ('refused' in answer) {
    await view.handChannelAnswer(id, null)
    return answer.refused
  }
  let channel: string | null = null
  let refused: string | null = null
  await answerChannelRequest(
    { type: CHANNEL_REQUEST_MESSAGE, requestId, ticket: answer.ticket, offer },
    hub,
    (said) => {
      if ('answer' in said) channel = said.answer
      else refused = said.refused
    },
  )
  await view.handChannelAnswer(id, channel)
  return refused
}
