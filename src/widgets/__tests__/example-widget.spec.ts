/**
 * The example design (planning#1353): seeded once on a hub that answered "no designs", never before the answer,
 * never over existing designs, never again after the operator deleted it, on the lowest controllable device.
 */
import { describe, expect, it } from 'vitest'
import type { DeviceSearchItem } from '@dominevo/types'
import { listWithout } from '../designer/widget-draft.js'
import { planSave } from '../designer/widget-save.js'
import {
  EXAMPLE_WIDGET_ID,
  attemptExampleSeed,
  decideExample,
  exampleDeviceOf,
  exampleDraft,
  type ExampleInput,
  type ExampleMemo,
  type ExampleSeedPorts,
} from '../example-widget.js'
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

const ANSWERED: ExampleInput = { hubKey: 'hub-a', scopedTo: 'hub-a', raw: undefined, syncState: 'synced', syncedFor: 'hub-a', devices: FLEET }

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

  it('does not take the previous hub’s synced for the new hub’s answer (a switch A to B)', () => {
    // B's store loaded, no row yet, and the engine still reports A's synced.
    const switched: ExampleInput = { ...ANSWERED, hubKey: 'hub-b', scopedTo: 'hub-b', syncedFor: 'hub-a' }
    expect(decideExample(switched)).toEqual({ kind: 'skip', reason: 'hub-not-answered' })
    expect(decideExample({ ...switched, syncedFor: 'hub-b' })).toMatchObject({ kind: 'seed' })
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

  it('binds its first value with the control default tap', () => {
    const draft = exampleDraft(device(5, 'switch'), 'Example: Device 5')
    expect(draft.id).toBe(EXAMPLE_WIDGET_ID)
    expect(draft).toMatchObject({ place: 'home', type: 'control', variant: 'state' })
    expect(draft.tap).toBe('primary-action')
    expect(draft.bindings).toEqual([{ key: 'main', deviceId: 5, cap: 'switch', path: 'on' }])
  })

  it('falls back to a value that opens the device when the device has no primary action', () => {
    const draft = exampleDraft(device(6, 'sensor', { values: [{ cap: 'temperature-sensor', path: 'value', label: 'Temp', reading: '21 °C' }] }), 'Example: Device 6')
    expect(draft).toMatchObject({ place: 'home', type: 'value', tap: 'open-device' })
    expect(exampleDraft(device(7, 'light'), 'x').type).toBe('control')
  })
})

describe('attemptExampleSeed', () => {
  function harness(rawNow: () => unknown = () => undefined) {
    const writes: (readonly unknown[])[] = []
    const said: { message: string; data: { reason?: string }; deviceId?: number }[] = []
    const memo: ExampleMemo = { seededFor: null, lastReason: null }
    const ports: ExampleSeedPorts = {
      rawNow,
      write: (list) => writes.push(list),
      nameOf: (name) => `Example: ${name}`,
      say: (message, data, deviceId) => said.push({ message, data, ...(deviceId !== undefined ? { deviceId } : {}) }),
    }
    return { writes, said, memo, ports }
  }

  it('writes the example once, names it, and logs the picked device id', () => {
    const h = harness()
    attemptExampleSeed(ANSWERED, h.memo, h.ports)
    attemptExampleSeed(ANSWERED, h.memo, h.ports)
    expect(h.writes).toHaveLength(1)
    expect(validDesigns(h.writes[0]).designs.map((d) => d.name)).toEqual(['Example: Device 5'])
    expect(h.said).toEqual([{ message: 'example widget seeded', data: {}, deviceId: 5 }])
  })

  it('reads the store again at the write: a list that appeared since the render is not overwritten', () => {
    const h = harness(() => [{ id: 'w1' }])
    attemptExampleSeed(ANSWERED, h.memo, h.ports)
    expect(h.writes).toEqual([])
    expect(h.said).toEqual([{ message: 'example widget not seeded', data: { reason: 'designs-exist' } }])
  })

  it('reports a reason once per change, not once per render', () => {
    const h = harness()
    const waiting: ExampleInput = { ...ANSWERED, syncState: 'syncing' }
    attemptExampleSeed(waiting, h.memo, h.ports)
    attemptExampleSeed(waiting, h.memo, h.ports)
    attemptExampleSeed({ ...waiting, devices: undefined, syncState: 'synced' }, h.memo, h.ports)
    expect(h.said.map((s) => s.data.reason)).toEqual(['hub-not-answered', 'devices-not-answered'])
  })
})
