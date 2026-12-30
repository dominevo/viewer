/**
 * talk-session-request: the hub's gated request for a talk over the media connection (planning#1368), with the login
 * the page has now: an account, a share link or a notification. The login goes in the header, never in the address.
 */
import { type AskForTalkSession, talkSessionAnswerOf } from '@dominevo/ui-library/media-player'
import { authorizationHeaders } from '../embed/transport-auth'

export interface TalkSessionRequest {
  readonly hubUrl: string
  /** Read for each request: the host renews it. Empty behind a relay that has its own. */
  readonly token: () => string
}

export function createTalkSessionRequest({ hubUrl, token }: TalkSessionRequest): AskForTalkSession {
  const hub = hubUrl.replace(/\/+$/, '')
  return async ({ camera, sid, signal }) => {
    const goesOn = sid === null ? '' : `?sid=${encodeURIComponent(sid)}`
    const response = await fetch(`${hub}/addon/stream-broker/talk/${String(camera)}/session${goesOn}`, {
      method: 'POST',
      headers: authorizationHeaders(token()),
      signal,
    })
    return talkSessionAnswerOf(response)
  }
}
