/**
 * talk-session-request: the hub's gated request for a talk over the media connection (planning#1368), with the login
 * the page has now: an account, a share link or a notification. The login goes in the header, never in the address. So
 * does the talk session that goes on, to a hub that takes it there.
 */
import { type AskForTalkSession, talkSessionAnswerOf } from '@dominevo/ui-library/media-player'
import { authorizationHeaders } from '../embed/transport-auth'

export interface TalkSessionRequest {
  readonly hubUrl: string
  /** Read for each request: the host renews it. Empty behind a relay that has its own. */
  readonly token: () => string
  /** What the hub said last that it can do. `null`: nothing is known. */
  readonly features: () => readonly string[] | null
}

/** A hub with this feature takes the talk session in {@link TALK_SESSION_HEADER}. */
const IN_HEADER_FEATURE = 'sound-only'
const TALK_SESSION_HEADER = 'x-dominevo-talk-session'

export function createTalkSessionRequest({ hubUrl, token, features }: TalkSessionRequest): AskForTalkSession {
  const hub = hubUrl.replace(/\/+$/, '')
  return async ({ camera, sid, signal }) => {
    const isInHeader = features()?.includes(IN_HEADER_FEATURE) === true
    const goesOn = sid === null || isInHeader ? '' : `?sid=${encodeURIComponent(sid)}`
    const response = await fetch(`${hub}/addon/stream-broker/talk/${String(camera)}/session${goesOn}`, {
      method: 'POST',
      headers: { ...authorizationHeaders(token()), ...(sid !== null && isInHeader ? { [TALK_SESSION_HEADER]: sid } : {}) },
      signal,
    })
    return talkSessionAnswerOf(response)
  }
}
