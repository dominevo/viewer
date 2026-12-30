/**
 * The doorbell calls, followed with the ring and not with a screen (planning#1756): from the first state native
 * publishes of a call until its end, one pass keeper for each, and at the end what the hub is told. A call rings, and is answered, before there is a screen
 * or a connection, so the keeper waits for both the connection and the server the ring was opened on.
 */
import { log } from '../lib/logger.js'
import { getBoundHubServerId } from '../notifications/registration/runtime.js'
import { answeredCallServer, callSoundOf, isAnsweredCall } from './answered-ring.js'
import { noteNativeTellsHub, releaseAnsweredCall, tellCallAnswered, tellCallOver } from './call-over.js'
import { keepCallPass, type CallPassKeeper, type CallPassKeeping } from './call-pass.js'
import { callPassPort, hubProofAt } from './call-pass-adapter.js'
import { parseCallStatus } from './call-sound.js'

export interface RingPassConnection {
  /** The address the app is connected and signed in at; null while it is not. */
  address(): string | null
  /** Which person is signed in: another number is another person. */
  person(): number
}

/** The part of the push kit a ring's pass needs. */
export interface RingPassKit {
  onRingEvent(event: 'onRingCall' | 'onRingEnded', listener: (body: Readonly<Record<string, unknown>>) => void): () => void
  ringCallState(callId: string): Promise<unknown>
  handRingPass: CallPassKeeping['hand']
}

interface Kept {
  readonly keeper: CallPassKeeper
  readonly deviceId: number
  /** An event was heard: what is read is older. */
  isHeard: boolean
}

let connection: RingPassConnection | null = null
const calls = new Map<string, Kept>()
const over = new Set<string>()
const hubTooOld = new Set<string>()

/** The connection the app has now. The returned function takes it away again. */
export function attachRingPassConnection(next: RingPassConnection): () => void {
  connection = next
  return () => {
    if (connection === next) connection = null
  }
}

/** The hub of this call said that it cannot give a pass. */
export function isCallHubTooOld(callId: string): boolean {
  return hubTooOld.has(callId)
}

export function resetRingPasses(): void {
  for (const { keeper } of calls.values()) keeper.stop()
  calls.clear()
  over.clear()
  hubTooOld.clear()
  connection = null
}

function end(callId: string, deviceId: number | undefined): void {
  releaseAnsweredCall(callId)
  tellCallOver(callId, deviceId ?? calls.get(callId)?.deviceId)
  over.add(callId)
  calls.get(callId)?.keeper.stop()
  calls.delete(callId)
}

function keep(callId: string, deviceId: number, kit: RingPassKit, savedServers: () => number): Kept {
  const known = calls.get(callId)
  if (known !== undefined) return known
  const keeper = keepCallPass(
    {
      callId,
      deviceId,
      get serverId() {
        return answeredCallServer(callId)
      },
    },
    {
      port: callPassPort,
      address: (serverId) => {
        // With several servers, which hub rang is not known before the answer: another one would refuse the call.
        if (!isAnsweredCall(callId) && savedServers() > 1) return null
        if (serverId !== null && getBoundHubServerId() !== serverId) return null
        return connection?.address() ?? null
      },
      person: () => connection?.person() ?? 0,
      proof: hubProofAt,
      hand: (...args) => kit.handRingPass(...args),
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      warn: (message, detail) => log.warn('ring', message, detail),
      notSupported: () => {
        hubTooOld.add(callId)
      },
    },
  )
  const kept: Kept = { keeper, deviceId, isHeard: false }
  calls.set(callId, kept)
  return kept
}

export interface RingPassFollowing {
  /** Asks native for the state of a call that may have been published before this listened. */
  read(callId: string): Promise<void>
  /** Stops listening. The calls under way keep their keepers. */
  stop(): void
}

export function followRingPasses(kit: RingPassKit, savedServers: () => number): RingPassFollowing {
  const heard = (raw: unknown, isEvent: boolean): void => {
    const status = parseCallStatus(raw)
    const deviceId: unknown = typeof raw === 'object' && raw !== null ? Reflect.get(raw, 'deviceId') : undefined
    if (status === null || typeof deviceId !== 'number') return
    if (status.tellsHub) noteNativeTellsHub(status.callId)
    if (over.has(status.callId)) return
    if (status.state === 'ended') return end(status.callId, deviceId)
    // A native call goes live with a page or without one.
    if (status.state === 'live' && callSoundOf(status.callId) === 'native') tellCallAnswered(status.callId, deviceId)
    const kept = keep(status.callId, deviceId, kit, savedServers)
    if (!isEvent && kept.isHeard) return
    kept.isHeard ||= isEvent
    kept.keeper.need(status.needsPass)
  }
  const unsubscribes = [
    kit.onRingEvent('onRingCall', (body) => heard(body, true)),
    kit.onRingEvent('onRingEnded', (body) => {
      const deviceId = body['deviceId']
      if (typeof body['callId'] === 'string') end(body['callId'], typeof deviceId === 'number' ? deviceId : undefined)
    }),
  ]
  return {
    read: async (callId) => {
      try {
        heard(await kit.ringCallState(callId), false)
      } catch (e) {
        log.warn('ring', 'the call could not be asked for its pass', { error: e instanceof Error ? e.message : String(e) })
      }
    },
    stop: () => {
      for (const unsubscribe of unsubscribes) unsubscribe()
    },
  }
}
