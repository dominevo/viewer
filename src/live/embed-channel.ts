/**
 * Per-device command channel between a player page and the talk button of the same camera. The player owns the page and
 * registers a channel keyed by deviceId; the button posts `setMic` and follows `micState`. In the browser the page is
 * the iframe of `LiveView.web`; in the app it is the web view, while its picture is on the hub's media connection
 * (planning#1368). Pure (no DOM).
 */
import type { MicState, PlayerCommand } from './embed-player-messages.js'
import type { TalkNote } from './talk-notes.js'

export interface MicReport {
  readonly state: MicState
  /** Why it is an `error`, where the page says it. */
  readonly reason: TalkNote | null
}

/** Before a page said anything, and without one. */
export const MIC_IDLE: MicReport = { state: 'idle', reason: null }

export interface EmbedChannel {
  readonly postCommand: (command: PlayerCommand) => void
  readonly getMicState: () => MicState
  /** Another object for each report of the page, also when it says the same again. */
  readonly getMic: () => MicReport
  readonly setMicState: (state: MicState, reason?: TalkNote | null) => void
  readonly subscribeMicState: (cb: (state: MicState) => void) => () => void
  unregister?: () => void
}

export function createEmbedChannel(send: (command: PlayerCommand) => void = () => {}): EmbedChannel {
  let mic: MicReport = MIC_IDLE
  const subs = new Set<(state: MicState) => void>()
  return {
    postCommand: (command) => send(command),
    getMicState: () => mic.state,
    getMic: () => mic,
    setMicState: (state, reason = null) => {
      mic = { state, reason }
      for (const cb of subs) cb(state)
    },
    subscribeMicState: (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
  }
}

/** The pages of a camera, the newest last: it is the one in front, and the others are still there under it. */
const registry = new Map<number, readonly EmbedChannel[]>()
const watchers = new Set<() => void>()
const changed = (): void => {
  for (const watcher of [...watchers]) watcher()
}

export function registerEmbedChannel(deviceId: number, channel: EmbedChannel): () => void {
  const without = (): readonly EmbedChannel[] => (registry.get(deviceId) ?? []).filter((other) => other !== channel)
  const off = (): void => {
    if (registry.get(deviceId)?.includes(channel) !== true) return
    const rest = without()
    if (rest.length === 0) registry.delete(deviceId)
    else registry.set(deviceId, rest)
    changed()
  }
  channel.unregister = off
  registry.set(deviceId, [...without(), channel])
  changed()
  return off
}

export function getEmbedChannel(deviceId: number): EmbedChannel | undefined {
  return registry.get(deviceId)?.at(-1)
}

/** A page may come after the button that talks through it, and go before it. */
export function subscribeEmbedChannels(cb: () => void): () => void {
  watchers.add(cb)
  return () => void watchers.delete(cb)
}
