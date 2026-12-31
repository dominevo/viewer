/** The rules of the Android call pushes that live in Android classes, which no gate compiles (planning#1756). */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const NATIVE = path.resolve(__dirname, '../../android/src/main/java/expo/modules/dominevopushkit')
const source = (name: string): string => readFileSync(path.join(NATIVE, name), 'utf8')

/** From `from` up to the next `to`, so a rule is looked for only where it holds. */
function part(name: string, from: string, to: string): string {
  const text = source(name)
  const start = text.indexOf(from)
  expect(start).toBeGreaterThanOrEqual(0)
  const end = text.indexOf(to, start + from.length)
  return text.slice(start, end < 0 ? undefined : end)
}

describe('the Android call pushes, in the classes of Android', () => {
  it('keeps the registrations, the ids rung and the switch-off out of backups and device transfers', () => {
    const callPush = source('CallPush.kt')
    expect(callPush).toContain('noBackupFilesDir')
    expect(callPush).not.toContain('getSharedPreferences')
  })

  it('stops ringing before the revocation is queued', () => {
    const revoke = part('AndroidCallPushModule.kt', 'AsyncFunction("revoke")', 'AsyncFunction(')
    expect(revoke.indexOf('.mute(hubKey)')).toBeGreaterThanOrEqual(0)
    expect(revoke.indexOf('.mute(hubKey)')).toBeLessThan(revoke.indexOf('later(promise)'))
  })

  it('never gives the relay a token on the thread that takes the messages', () => {
    const newToken = part('CallPushService.kt', 'override fun onNewToken', '  /**')
    expect(newToken).toContain('onCallWork { CallPush.registrar(context).applyToken(token) }')
    expect(part('CallPushService.kt', 'private fun flow()', '  /**')).toContain('later = { run -> onCallWork(run) }')
  })

  it('logs a ring dropped before Android 8', () => {
    expect(part('CallPushService.kt', '!CallPush.isSupported', 'try {')).toContain('call push dropped: not-supported')
  })

  it('holds the microphone only for a call answered on this phone', () => {
    const start = part('RingModule.kt', 'AsyncFunction("startTalkService")', 'AsyncFunction("stopTalkService")')
    expect(start.indexOf('!RingEnds.answered.contains(callId)')).toBeGreaterThanOrEqual(0)
    expect(start.indexOf('!RingEnds.answered.contains(callId)')).toBeLessThan(start.indexOf('RingTalkService.start('))
    expect(part('RingModule.kt', 'AsyncFunction("consumeAnsweredRing")', 'AsyncFunction(')).toContain('RingEnds.answered.add(')
  })
})
