import { describe, expect, it } from 'vitest'

import { formatEventValue, parseDeviceEvents } from '../device-events-model.js'
import { singleDeviceRow } from '../device-controls-model.js'
import type { AccessoryPanelDevice } from '../../accessories/accessory-panel-rows.js'

const DEVICE: AccessoryPanelDevice = {
  id: 7,
  name: 'Hall lamp',
  type: 'light',
  online: true,
  features: [],
  location: null,
  role: null,
  displayIcon: null,
}

describe('parseDeviceEvents', () => {
  it('maps a command row and a device-made change, keeping the order the hub sent', () => {
    const page = parseDeviceEvents({
      transitions: [
        {
          id: '7:200:1', deviceId: 7, at: 200, capName: 'switch', field: 'on', from: false, to: true, outcome: 'ok',
          actor: { kind: 'user', userId: 'u1', username: 'ada', credential: 'session' },
        },
        { id: 'chg:7:100:switch.on', deviceId: 7, at: 100, capName: 'switch', field: 'on', from: true, to: false, outcome: 'device', actor: { kind: 'device' } },
      ],
      nextCursor: null,
    })
    expect(page?.rows.map((r) => r.id)).toEqual(['7:200:1', 'chg:7:100:switch.on'])
    expect(page?.rows[0]).toMatchObject({ what: 'switch.on', from: 'false', to: 'true', tone: 'success', actorKind: 'user', actorName: 'ada' })
    expect(page?.rows[1]).toMatchObject({ tone: 'neutral', actorKind: 'device', actorName: null })
  })

  it('a failed command is danger, and a command with no field effect is named by its method with no values', () => {
    const page = parseDeviceEvents({
      transitions: [
        {
          id: '7:300:1', deviceId: 7, at: 300, capName: 'power-source', field: '*', from: null, to: null, outcome: 'failed',
          actor: { kind: 'addon', addonId: 'provider-x' }, command: { commandId: 'c', method: 'forceRestart', args: {}, requestedAt: 299 },
        },
      ],
      nextCursor: null,
    })
    expect(page?.rows[0]).toMatchObject({ what: 'forceRestart', from: null, to: null, tone: 'danger', actorKind: 'addon', actorName: 'provider-x' })
  })

  it('drops a row that does not read and refuses an answer of the wrong shape', () => {
    const page = parseDeviceEvents({ transitions: [{ id: 'x' }, { id: 'ok', at: 1, capName: 'c', field: 'f', from: 1, to: 2, outcome: 'ok', actor: { kind: 'robot' } }] })
    expect(page?.rows).toHaveLength(1)
    expect(page?.rows[0]?.actorKind).toBe('unknown')
    expect(parseDeviceEvents(null)).toBeNull()
    expect(parseDeviceEvents({ transitions: 'no' })).toBeNull()
  })

  it('formats values as one short line', () => {
    expect(formatEventValue(null)).toBe('-')
    expect(formatEventValue(0)).toBe('0')
    expect(formatEventValue({ a: 1 })).toBe('{...}')
  })
})

describe('singleDeviceRow', () => {
  it('is the device under its hub name, a server row, never hidden', () => {
    const row = singleDeviceRow(DEVICE, {})
    expect(row).toMatchObject({ label: 'Hall lamp', origin: 'server', hidden: false })
    expect(row.device).toBe(DEVICE)
  })

  it('takes the icon by the accessory precedence: a role default wins over the type icon', () => {
    const plain = singleDeviceRow({ ...DEVICE, role: 'lamp' }, {})
    const withDefault = singleDeviceRow({ ...DEVICE, role: 'lamp' }, { lamp: 'sun' })
    expect(withDefault.iconKey).not.toBe(plain.iconKey)
  })
})
