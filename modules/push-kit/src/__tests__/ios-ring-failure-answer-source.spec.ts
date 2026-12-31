/** The one rule of a failed call that lives in the iPhone's module classes, which no test compiles (planning#1756). */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const MODULE = path.resolve(__dirname, '../../ios/Module')
const source = (name: string): string => readFileSync(path.join(MODULE, name), 'utf8')

describe('the stored answer of a call that failed with the app on screen', () => {
  it('is dropped in one place only, which keeps it until JavaScript has read it', () => {
    expect(source('RingCallCenter.swift')).not.toContain('clear(callId:')
    const live = source('RingCallCenter+Live.swift')
    expect(live).toContain('if !live.isSaidByPage(callId) { answeredStore?.clear(callId: callId) }')
    // Behind the state of the call, which is published after the answer has failed.
    expect(source('RingCallCenter.swift')).toContain('DispatchQueue.main.async { self?.dropAnswer(ring.callId) }')
  })
})
