/**
 * What one press of the talk button does (planning#972).
 *
 * Outside a ring call the button opens and closes the talk session. Inside one
 * the system owns a PlayAndRecord audio session for the whole call: closing the
 * talk session there would put the session back to playback-only and the call's
 * stream would die. So the first press opens the session, and every press after
 * it is a MUTE of the open session: the track is switched, nothing is torn down.
 */
export type TalkToggleAction = 'start' | 'stop' | 'mute' | 'unmute'

export function decideTalkToggle(input: {
  /** An answered ring call owns the audio session. */
  readonly ringCall: boolean
  /** A talk session is open (peer connection up), muted or not. */
  readonly sessionOpen: boolean
  /** The open session's microphone is muted. Meaningful only in a ring call. */
  readonly muted: boolean
}): TalkToggleAction {
  if (!input.sessionOpen) return 'start'
  if (!input.ringCall) return 'stop'
  return input.muted ? 'unmute' : 'mute'
}

/** Whether the microphone is live: an open session, and in a ring call one that is not muted. */
export function isMicLive(input: { readonly ringCall: boolean; readonly sessionOpen: boolean; readonly muted: boolean }): boolean {
  return input.sessionOpen && !(input.ringCall && input.muted)
}

/** Whether the audio session goes back to playback when a session is torn down: never under a live call, except when the call is over. */
export function restoresPlayback(input: { readonly ringCall: boolean; readonly callEnded: boolean }): boolean {
  return !input.ringCall || input.callEnded
}

/**
 * The system call UI reports its mute state, and the app reports its own to it, so both sides hear every change,
 * including their own. A report that already matches the microphone is an echo and does nothing.
 */
export function systemMuteNeedsToggle(input: { readonly micLive: boolean; readonly systemMuted: boolean }): boolean {
  return input.micLive === input.systemMuted
}

/**
 * The mute state the system call UI must show, or null while a start is in flight (the answer is not known yet).
 * Asserted again whenever a start settles, so a system report that was ignored while busy, and a start that failed,
 * cannot leave the system UI showing a microphone that is not there.
 */
export function ringMuteToAssert(input: { readonly talking: boolean; readonly busy: boolean }): boolean | null {
  return input.busy ? null : !input.talking
}
