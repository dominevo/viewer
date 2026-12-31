/**
 * Whose an answered call is (planning#1756): the person and the server it was answered on. When either is gone the call
 * is ended, with or without its screen.
 */
export interface CallSession {
  /** The active server; null with none. */
  readonly serverId: string | null
  /** Another number is another person. */
  readonly person: number
  readonly isSignedIn: boolean
  readonly savedServerIds: readonly string[]
}

/** `callServer` null: the server that was active at the answer. */
export function isCallLeftBehind(before: CallSession, after: CallSession, callServer: string | null): boolean {
  if (!after.isSignedIn) return true
  if (callServer !== null && !after.savedServerIds.includes(callServer)) return true
  // A call answered by switching to its server is that server's, whoever the switch came from.
  if (before.serverId !== after.serverId) return callServer !== after.serverId
  return before.person !== after.person
}
