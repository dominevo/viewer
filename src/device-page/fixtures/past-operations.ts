// i18n-ok-file: invented hub answers for the specs and the screenshots of a device's past; never shown to an operator
/** `deviceTransitions.listTransitions` and `deviceRuns.listRuns` as a hub answers them, told back from a given moment. */
const MINUTE = 60_000
const HOUR = 60 * MINUTE

type Raw = Readonly<Record<string, unknown>>

const user = (id: string, username: string): Raw => ({ kind: 'user', userId: id, username })
export const ANNA = user('u-anna', 'Anna')
export const LUCA = user('u-luca', 'Luca')

export function rawOperation(id: string, at: number, more: Raw): Raw {
  return { id, deviceId: 9101, at, capName: 'switch', field: 'on', from: null, to: null, outcome: 'ok', actor: ANNA, command: null, fire: null, ...more }
}

/** Newest first: a person, an automation, an addon, the device itself, a refused command. */
export function samplePast(now: number): Raw {
  return {
    transitions: [
      rawOperation('op-1', now - 12 * MINUTE, { from: false, to: true, command: { method: 'setState', args: { on: true }, error: null } }),
      rawOperation('op-2', now - 50 * MINUTE, { capName: 'climate-control', field: 'target', from: 20, to: 21.5, actor: LUCA, command: { method: 'setTarget', args: { target: 21.5 }, error: null } }),
      rawOperation('op-3', now - 26 * HOUR, { from: true, to: false, actor: { kind: 'action', actionId: 'a-1', automationId: null }, command: { method: 'setState', args: { on: false }, error: null } }),
      rawOperation('op-4', now - 27 * HOUR, { from: false, to: true, outcome: 'device', actor: { kind: 'device', principal: null } }),
      rawOperation('op-5', now - 28 * HOUR, { field: '*', outcome: 'failed', actor: ANNA, command: { method: 'setState', args: { on: true }, error: 'the device did not answer' } }),
    ],
    nextCursor: 'page-2',
  }
}

export function sampleRuns(now: number): Raw {
  return {
    runs: [
      { runId: 'r-1', deviceId: 9104, startedAt: now - 20 * MINUTE, durationMs: null, state: 'open', outcome: null, detail: {} },
      { runId: 'r-2', deviceId: 9104, startedAt: now - 25 * HOUR, durationMs: 72 * MINUTE, state: 'closed', outcome: 'completed', detail: { program: 'Deep', energyKwh: 0.834 } },
    ],
    nextCursor: null,
  }
}
