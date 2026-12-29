/**
 * "Opens on" (planning#1715) without a screen: how the mirrors read it, what a save sends, and which
 * choices a rule can make. The availability cases are the admin UI's own (`rule-form-opens-on.spec.ts`).
 */
import { describe, expect, it } from 'vitest'

import {
  NcListRulesResultSchema,
  NcRuleInputSchema,
  NcViewerRuleSchema,
  NcViewerTimelapseRuleSchema,
  type NcConditions,
  type Target,
  type TargetKind,
} from '../../../data/notification-center.js'
import { NcOpensOnNotKeptError } from '../../../data/nc-errors.js'
import { executeRuleSave, ruleSaveRequest } from '../../../screens/notifications/rule-editor/rule-draft-source.js'
import { timelapseSaveRequest } from '../../../screens/notifications/rule-editor/timelapse-source.js'
import { anyDebugTools, eventRuleOpensOnBlocks, TIMELAPSE_OPENS_ON_BLOCKS } from '../opens-on-model.js'
import { emptyRuleForm, inputToForm, type NcRuleFormState } from '../rule-editor.js'
import { emptyTimelapseForm, timelapseRuleToForm } from '../timelapse-form.js'

const STAMP = { createdBy: 'me', createdAt: 1, updatedAt: 2, readOnly: false }
const RAW = { id: 'r1', name: 'Door', delivery: 'immediate', targets: [{ targetId: 'phone' }], ...STAMP }
const stored = (over: Readonly<Record<string, unknown>> = {}) => NcViewerRuleSchema.parse({ ...RAW, ...over })
const SAVE = { ownTargetIds: ['phone'], isAdmin: true }

describe('reading: a value a newer hub wrote costs only itself', () => {
  it('keeps the rule and its other settings, on the rule and on one destination', () => {
    const { rules } = NcListRulesResultSchema.parse({
      rules: [{ ...RAW, opensOn: 'hologram', targetOverrides: { a: { opensOn: 'hologram', priority: 4 }, b: { opensOn: null }, c: { opensOn: 'clip' } } }],
    })
    expect(rules).toHaveLength(1)
    expect(rules[0]?.opensOn).toBeUndefined()
    expect(rules[0]?.targetOverrides?.['a']?.priority).toBe(4)
    expect(rules[0]?.targetOverrides?.['b']?.opensOn).toBeNull()
    expect(rules[0]?.targetOverrides?.['c']?.opensOn).toBe('clip')
  })

  it('what is saved is judged by the strict schema', () => {
    expect(NcRuleInputSchema.safeParse({ ...RAW, opensOn: 'hologram' }).success).toBe(false)
    expect(NcRuleInputSchema.parse({ ...RAW, opensOn: 'live' }).opensOn).toBe('live')
  })
})

describe('saving an event rule', () => {
  const save = (rule: ReturnType<typeof stored>, over: Partial<NcRuleFormState> = {}) => {
    const request = ruleSaveRequest({ ...inputToForm(rule), ...over }, rule, SAVE)
    if (request.mode !== 'update') throw new Error('an edit is an update')
    return request
  }

  it('sends the choice, and removes a stored one through `clear`', () => {
    expect(save(stored(), { opensOn: 'live' })).toMatchObject({ patch: { opensOn: 'live' }, clear: [] })
    const removed = save(stored({ opensOn: 'clip' }), { opensOn: undefined })
    expect(removed.patch).not.toHaveProperty('opensOn')
    expect(removed.clear).toEqual(['opensOn'])
  })

  it('neither sends nor removes a value it could not read, nor any destination\'s own', () => {
    const { patch, clear } = save(stored({ opensOn: 'hologram', targetOverrides: { phone: { opensOn: 'debug' } } }), { name: 'Gate' })
    expect(patch).not.toHaveProperty('opensOn')
    expect(patch).not.toHaveProperty('targetOverrides')
    expect(clear).toEqual([])
  })

  it('a new rule an old hub stored without the choice is adopted, with the sentence that says so', async () => {
    const adopted: string[][] = []
    const request = ruleSaveRequest({ ...inputToForm(stored()), opensOn: 'live' }, null, SAVE)
    const run = executeRuleSave(request, {
      create: () => Promise.reject(new NcOpensOnNotKeptError(stored())),
      update: () => Promise.reject(new Error('no update expected')),
      applyAi: () => Promise.resolve(),
      adopt: (rule, noticeKey) => adopted.push([rule.id, noticeKey]),
    })
    await expect(run).rejects.toBeInstanceOf(NcOpensOnNotKeptError)
    expect(adopted).toEqual([['r1', 'v2.nc.rules.editor.opensOn.notKept']])
  })
})

describe('saving a timelapse', () => {
  const TIMELAPSE = {
    ...STAMP,
    id: 't1',
    name: 'Yard',
    enabled: true,
    deviceIds: [1],
    schedule: { windows: [{ days: [1], startMinute: 0, endMinute: 60 }] },
    cadenceSec: 15,
    framerate: 10,
    previewMode: 'image',
    targets: [{ targetId: 'phone' }],
    priority: 3,
  }
  const rule = (over: Readonly<Record<string, unknown>> = {}) => NcViewerTimelapseRuleSchema.parse({ ...TIMELAPSE, ...over })

  it('sends only the change, and removes a stored choice through `clear`', () => {
    const plain = rule()
    expect(timelapseSaveRequest({ ...timelapseRuleToForm(plain), opensOn: 'live' }, plain, SAVE)).toMatchObject({ patch: { opensOn: 'live' }, clear: [] })
    const clip = rule({ opensOn: 'clip' })
    expect(timelapseSaveRequest(timelapseRuleToForm(clip), clip, SAVE)).toEqual({ mode: 'unchanged' })
    expect(timelapseSaveRequest({ ...timelapseRuleToForm(clip), opensOn: undefined }, clip, SAVE)).toMatchObject({ patch: {}, clear: ['opensOn'] })
    const later = rule({ opensOn: 'hologram' })
    expect(timelapseSaveRequest(timelapseRuleToForm(later), later, SAVE)).toEqual({ mode: 'unchanged' })
    expect(emptyTimelapseForm().opensOn).toBeUndefined()
  })
})

const DEVICES = [{ id: 1, type: 'camera' }, { id: 2, type: 'camera' }, { id: 9, type: 'light' }]
const form = (over: Partial<NcRuleFormState> = {}): NcRuleFormState => ({ ...emptyRuleForm(), ...over })
const only = (...ids: number[]): Partial<NcRuleFormState> => ({ deviceScope: { mode: 'only', include: ids, exclude: [], legacyBoth: false } })
const system = (systemEvent: NonNullable<NcConditions['systemEvent']>): Partial<NcRuleFormState> => ({ delivery: 'system-event', conditions: { systemEvent } })

describe('live: blocked only where no notification can be about a camera', () => {
  const live = (over: Partial<NcRuleFormState>, devices: typeof DEVICES | undefined = DEVICES) =>
    eventRuleOpensOnBlocks(form(over), devices, false).live

  it('one camera, several, all of them, or a device among cameras', () => {
    for (const over of [only(1), only(1, 2), only(1, 9), {}]) expect(live(over)).toBeUndefined()
  })

  it('no chosen device is a camera, once the devices are known; an unseen device is unknown', () => {
    expect(live(only(9))).toBe('liveNone')
    expect(eventRuleOpensOnBlocks(form(only(9)), undefined, false).live).toBeUndefined()
    expect(live(only(404))).toBeUndefined()
  })

  it('stays possible for a sensor and for an alarm', () => {
    expect(live({ ...only(9), delivery: 'device-event' })).toBeUndefined()
    expect(live(system({ kinds: ['alarm-triggered'] }))).toBeUndefined()
    expect(live(system({ kinds: ['alarm-triggered', 'device-offline'] }))).toBeUndefined()
  })

  it('reads the devices and types of a device-events rule, and the kinds of a system rule', () => {
    expect(live(system({ kinds: ['device-offline'] }))).toBeUndefined()
    expect(live(system({ kinds: ['device-offline'], deviceIds: [9] }))).toBe('liveNone')
    expect(live(system({ kinds: ['device-offline'], deviceTypes: ['light'] }))).toBe('liveNone')
    expect(live(system({ kinds: ['backup-completed'] }))).toBe('liveNone')
    expect(live(system({ kinds: ['backup-completed', 'export-completed'] }))).toBeUndefined()
  })
})

describe('clip and debug tools', () => {
  it('clip needs a clip or a GIF; debug needs a destination that has it, and pictures', () => {
    expect(eventRuleOpensOnBlocks(form(), DEVICES, false)).toEqual({ clip: 'clipOff', debug: 'debugRule' })
    expect(eventRuleOpensOnBlocks(form({ media: { gif: true } }), DEVICES, true)).toEqual({})
    expect(eventRuleOpensOnBlocks(form(system({ kinds: ['device-offline'] })), DEVICES, true)).toEqual({ clip: 'clipNever', debug: 'debugNothing' })
    expect(TIMELAPSE_OPENS_ON_BLOCKS).toEqual({ debug: 'debugNothing' })
  })

  it('counts the debug tools only of a destination that has an opened view, or may have one', () => {
    const target = (id: string, kind: string): Target => ({ id, name: id, kind, addonId: 'n', enabled: true, config: {} })
    const mail: TargetKind = {
      kind: 'mail', label: 'Mail', icon: 'mail', addonId: 'n', configSchema: {}, supportsDiscovery: false,
      caps: { attachments: { mediaTypes: ['image'], mode: 'url', max: 1 }, actions: 0, levels: [], format: ['text'], clickUrl: false, sound: false, ttl: false, bodyMaxLen: 100 },
    }
    const targets = [target('phone', 'app'), target('mail', 'mail')]
    const on = { phone: { debugTools: true }, mail: { debugTools: true } }
    expect(anyDebugTools(['mail'], on, targets, [mail])).toBe(false)
    expect(anyDebugTools(['mail', 'phone'], on, targets, [mail])).toBe(true)
    expect(anyDebugTools(['mail'], on, targets, undefined)).toBe(true)
    expect(anyDebugTools(['phone'], undefined, targets, [mail])).toBe(false)
  })
})
