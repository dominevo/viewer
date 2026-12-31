/**
 * What the hub is told of an answered call, and what a call with native sound holds after its page is gone
 * (planning#1756). Once per call, by whoever learns it first: the page, or the ring's follower.
 *
 * The hub's `declineCall` from the phone that answered ENDS the call there, so it is sent only for a call that is over.
 * Native with a credential of its own tells the hub itself, and then the app says nothing.
 */
import { audioOwners } from '../audio/audio-owners.js'
import { log } from '../lib/logger.js'
import { answeredCallServer, forgetAnsweredCalls, isAnsweredCall, listAnsweredCalls } from './answered-ring.js'
import { endCall } from './end-call.js'
import { ringReplyPorts } from './ring-reply-ports.js'
import { replyToRing, type RingReply } from './ring-reply.js'

interface HeldCall {
  readonly deviceId: number
  readonly release: () => void
}

const saidAnswer = new Set<string>()
const saidOver = new Set<string>()
const nativeTells = new Set<string>()
const finished = new Set<string>()
const held = new Map<string, HeldCall>()

function send(reply: RingReply, callId: string, deviceId: number | undefined): void {
  log.info('ring', 'telling the hub what this phone did', { ...(deviceId === undefined ? {} : { tags: { deviceId } }), reply })
  void replyToRing(reply, { callId, serverId: answeredCallServer(callId) }, ringReplyPorts())
}

export function tellCallAnswered(callId: string, deviceId: number | undefined): void {
  if (!isAnsweredCall(callId) || saidAnswer.has(callId) || saidOver.has(callId)) return
  saidAnswer.add(callId)
  send('answer', callId, deviceId)
}

export function noteNativeTellsHub(callId: string): void {
  nativeTells.add(callId)
}

export function tellCallOver(callId: string, deviceId: number | undefined): void {
  if (!isAnsweredCall(callId) || saidOver.has(callId)) return
  saidOver.add(callId)
  if (!nativeTells.has(callId)) send('decline', callId, deviceId)
}

/** An answered call whose sound is native keeps the app's audio claim until it is over, page or none. */
export function holdAnsweredCall(callId: string, deviceId: number): void {
  if (finished.has(callId) || held.has(callId)) return
  held.set(callId, { deviceId, release: audioOwners.claim('call') })
}

export function releaseAnsweredCall(callId: string): void {
  finished.add(callId)
  held.get(callId)?.release()
  held.delete(callId)
}

/** Another call was answered: one that went on with no page is over. */
export function endOtherHeldCalls(callId: string): void {
  for (const [other, { deviceId }] of [...held]) {
    if (other === callId) continue
    releaseAnsweredCall(other)
    tellCallOver(other, deviceId)
    void endCall({ deviceId, callId: other, endSystemCall: true })
  }
}

/** Ends every answered call that `isLeft` says nobody of this session owns any more: its microphone closes. */
export function endCallsLeftBehind(isLeft: (serverId: string | null) => boolean): void {
  for (const { callId, serverId, deviceId } of listAnsweredCalls()) {
    if (finished.has(callId) || !isLeft(serverId)) continue
    releaseAnsweredCall(callId)
    tellCallOver(callId, deviceId)
    void endCall({ deviceId, callId, endSystemCall: true })
  }
}

export function resetCallEnds(): void {
  for (const { release } of held.values()) release()
  for (const set of [saidAnswer, saidOver, nativeTells, finished]) set.clear()
  held.clear()
  forgetAnsweredCalls()
}
