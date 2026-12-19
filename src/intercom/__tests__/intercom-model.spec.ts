import { describe, expect, it } from 'vitest'
import type { WalkieTargetItem } from 'dominevo-push-kit'

import {
  TALK_IDLE,
  buildIntercomList,
  canBeCalled,
  holdsFloor,
  needsRejoin,
  registrationOf,
  supportOf,
  talkReducer,
  targetsOf,
  type IntercomRow,
  type TalkEvent,
  type TalkState,
} from '../intercom-model.js'

const items: readonly WalkieTargetItem[] = [
  { kind: 'device', id: 7, name: 'Kitchen iPad', ownerName: 'Ada', available: true },
  { kind: 'group', id: 'g1', name: 'Everyone' },
  { kind: 'device', id: 8, name: 'Hall phone', available: false, reason: 'dnd' },
  { kind: 'device', id: 9, name: 'Old tablet', available: false, reason: 'no-transport' },
]

function row(key: string): IntercomRow {
  const found = [...buildIntercomList(items).devices, ...buildIntercomList(items).groups].find((r) => r.key === key)
  if (found === undefined) throw new Error(key)
  return found
}

function run(events: readonly TalkEvent[], from: TalkState = TALK_IDLE): TalkState {
  return events.reduce(talkReducer, from)
}

describe('the target list', () => {
  it('splits groups from devices and keeps the hub order within each', () => {
    const list = buildIntercomList(items)
    expect(list.groups.map((r) => r.name)).toEqual(['Everyone'])
    expect(list.devices.map((r) => r.name)).toEqual(['Kitchen iPad', 'Hall phone', 'Old tablet'])
  })

  it('marks a do-not-disturb device unavailable for that reason, another unavailable device as unreachable', () => {
    expect(row('device:7').state).toBe('ready')
    expect(row('device:8').state).toBe('dnd')
    expect(row('device:9').state).toBe('unreachable')
    expect(row('group:g1').state).toBe('ready')
  })

  it('keeps the owner of a device only', () => {
    expect(row('device:7').ownerName).toBe('Ada')
    expect(row('group:g1').ownerName).toBeNull()
  })

  it('tells a list that did not answer from one that answered empty', () => {
    expect(targetsOf(null)).toEqual({ status: 'unanswered' })
    expect(targetsOf([])).toEqual({ status: 'answered', list: { groups: [], devices: [] } })
  })
})

describe('support', () => {
  it('is unsupported without the module, and while the build has the walkie off', () => {
    expect(supportOf({ moduleAvailable: false, enabled: null })).toBe('unsupported')
    expect(supportOf({ moduleAvailable: true, enabled: false })).toBe('unsupported')
    expect(supportOf({ moduleAvailable: true, enabled: null })).toBe('checking')
    expect(supportOf({ moduleAvailable: true, enabled: true })).toBe('supported')
  })

  it('can be called only when joined and not in do-not-disturb', () => {
    expect(canBeCalled({ joined: true, doNotDisturb: false })).toBe(true)
    expect(canBeCalled({ joined: true, doNotDisturb: true })).toBe(false)
    expect(canBeCalled({ joined: false, doNotDisturb: false })).toBe(false)
  })

  it('claims "not set up" only from an answer of no registration', () => {
    expect(registrationOf(undefined)).toBe('unknown')
    expect(registrationOf(null)).toBe('missing')
    expect(registrationOf(12)).toBe('registered')
  })

  it('rejoins when the system has issued no channel token', () => {
    expect(needsRejoin(null)).toBe(true)
    expect(needsRejoin('')).toBe(true)
    expect(needsRejoin('ab12')).toBe(false)
  })
})

describe('hold to talk', () => {
  it('goes press, started, release', () => {
    const pressed = run([{ type: 'press', row: row('device:7') }])
    expect(pressed).toMatchObject({ phase: 'starting', released: false })
    const talking = run([{ type: 'started', ok: true }], pressed)
    expect(talking.phase).toBe('talking')
    expect(run([{ type: 'release' }], talking)).toEqual(TALK_IDLE)
  })

  it('ignores a press on a row in do-not-disturb or unreachable', () => {
    expect(run([{ type: 'press', row: row('device:8') }])).toEqual(TALK_IDLE)
    expect(run([{ type: 'press', row: row('device:9') }])).toEqual(TALK_IDLE)
  })

  it('does not take a second floor while one is held', () => {
    const first = run([{ type: 'press', row: row('device:7') }])
    expect(run([{ type: 'press', row: row('group:g1') }], first)).toBe(first)
  })

  it('a finger lifted before the answer ends the call when the answer comes', () => {
    const lifted = run([{ type: 'press', row: row('device:7') }, { type: 'release' }])
    expect(lifted).toMatchObject({ phase: 'starting', released: true })
    expect(run([{ type: 'started', ok: true }], lifted)).toEqual(TALK_IDLE)
  })

  it('a refusal is shown until dismissed, and a new press clears it', () => {
    const refused = run([{ type: 'press', row: row('device:7') }, { type: 'started', ok: false }])
    expect(refused.phase).toBe('refused')
    expect(run([{ type: 'dismiss' }], refused)).toEqual(TALK_IDLE)
    expect(run([{ type: 'press', row: row('group:g1') }], refused).phase).toBe('starting')
  })

  it('an end from the channel drops the floor, and an answer after it is ignored', () => {
    const talking = run([{ type: 'press', row: row('device:7') }, { type: 'started', ok: true }])
    expect(run([{ type: 'ended' }], talking)).toEqual(TALK_IDLE)
    expect(run([{ type: 'started', ok: true }])).toEqual(TALK_IDLE)
  })

  it('an end that overtakes the start answer still lets a refusal show, and drops a grant', () => {
    const ended = run([{ type: 'press', row: row('device:7') }, { type: 'ended' }])
    expect(ended).toMatchObject({ phase: 'starting', ended: true })
    expect(run([{ type: 'started', ok: false }], ended).phase).toBe('refused')
    expect(run([{ type: 'started', ok: true }], ended)).toEqual(TALK_IDLE)
  })

  it('holds the floor while starting and talking only', () => {
    expect(holdsFloor(TALK_IDLE)).toBe(false)
    const starting = run([{ type: 'press', row: row('device:7') }])
    expect(holdsFloor(starting)).toBe(true)
    expect(holdsFloor(run([{ type: 'started', ok: false }], starting))).toBe(false)
  })
})
