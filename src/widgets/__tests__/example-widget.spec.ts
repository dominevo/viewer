/**
 * The example design (planning#1353): seeded once on a hub that answered "no designs", never before the answer,
 * never over existing designs, never again after the operator deleted it, on the lowest controllable device.
 */
import { describe, expect, it } from 'vitest'
import type { DeviceSearchItem } from '@dominevo/types'
import { listWithout } from '../designer/widget-draft.js'
import { planSave } from '../designer/widget-save.js'
import { EXAMPLE_WIDGET_ID, decideExample, exampleDeviceOf, exampleDraft, type ExampleInput } from '../example-widget.js'
import { validDesigns } from '../../store/widget-designs-store.js'

function device(id: number, type: string, over: Partial<DeviceSearchItem> = {}): DeviceSearchItem {
  return {
    id,
    name: `Device ${String(id)}`,
    type,
    location: null,
    integrationId: null,
    integrationLabel: null,
    online: true,
    disabled: false,
    compatible: true,
    values: [{ cap: 'switch', path: 'on', label: 'On', reading: 'Off' }],
    ...over,
  } as DeviceSearchItem
}

const FLEET = [device(9, 'sensor'), device(7, 'light'), device(3, 'sensor'), device(5, 'switch'), device(2, 'camera')]

const ANSWERED: ExampleInput = { hubKey: 'hub-a', scopedTo: 'hub-a', raw: undefined, syncState: 'synced', devices: FLEET }

describe('example widget decision', () => {
  it('seeds on a hub that answered with no designs row', () => {
    expect(decideExample(ANSWERED)).toMatchObject({ kind: 'seed' })
  })

  it('does not seed before the hub answered (an unanswered pull is not "no designs")', () => {
    for (const syncState of ['syncing', 'error', 'local-only'] as const) {
      expect(decideExample({ ...ANSWERED, syncState })).toEqual({ kind: 'skip', reason: 'hub-not-answered' })
    }
    expect(decideExample({ ...ANSWERED, scopedTo: null })).toEqual({ kind: 'skip', reason: 'not-hydrated' })
    expect(decideExample({ ...ANSWERED, scopedTo: 'hub-b' })).toEqual({ kind: 'skip', reason: 'not-hydrated' })
    expect(decideExample({ ...ANSWERED, hubKey: null })).toEqual({ kind: 'skip', reason: 'no-hub' })
  })

  it('does not seed when the list exists, whether it holds designs or was emptied by the operator', () => {
    expect(decideExample({ ...ANSWERED, raw: [{ id: 'w1' }] })).toEqual({ kind: 'skip', reason: 'designs-exist' })
    expect(decideExample({ ...ANSWERED, raw: [] })).toEqual({ kind: 'skip', reason: 'designs-exist' })
  })

  it('waits for the device answer, and seeds nothing on a hub without a usable device', () => {
    expect(decideExample({ ...ANSWERED, devices: undefined })).toEqual({ kind: 'skip', reason: 'devices-not-answered' })
    expect(decideExample({ ...ANSWERED, devices: [device(1, 'camera'), device(4, 'light', { online: false })] })).toEqual({
      kind: 'skip',
      reason: 'no-devices',
    })
  })

  it('does not come back after the example was deleted', () => {
    const seeded = decideExample(ANSWERED)
    if (seeded.kind !== 'seed') throw new Error('expected a seed')
    const plan = planSave(undefined, true, exampleDraft(seeded.device, 'Example'))
    if (plan.kind !== 'ok') throw new Error('the example must be a valid design')
    expect(validDesigns(plan.list).designs.map((d) => d.id)).toEqual([EXAMPLE_WIDGET_ID])
    const afterDelete = listWithout(plan.list, EXAMPLE_WIDGET_ID)
    expect(afterDelete).toEqual([])
    expect(decideExample({ ...ANSWERED, raw: afterDelete })).toEqual({ kind: 'skip', reason: 'designs-exist' })
  })
})

describe('example device', () => {
  it('is the lowest id among the controllable readable devices, whatever the order of the page', () => {
    expect(exampleDeviceOf(FLEET)?.id).toBe(5)
    expect(exampleDeviceOf([...FLEET].reverse())?.id).toBe(5)
  })

  it('falls back to the lowest readable device when nothing is controllable', () => {
    expect(exampleDeviceOf([device(9, 'sensor'), device(3, 'sensor'), device(1, 'sensor', { values: [] })])?.id).toBe(3)
  })

  it('binds its first value with the template default tap', () => {
    const draft = exampleDraft(device(5, 'switch'), 'Example: Device 5')
    expect(draft.id).toBe(EXAMPLE_WIDGET_ID)
    expect(draft.template).toBe('device-state')
    expect(draft.tap).toBe('open-device')
    expect(draft.bindings).toEqual([{ key: 'main', deviceId: 5, cap: 'switch', path: 'on' }])
  })
})
