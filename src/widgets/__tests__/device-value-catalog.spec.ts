import { describe, expect, it, vi } from 'vitest'
import type { DeviceSearchItem } from '@dominevo/types'
import { DEVICE_VALUES_MAX, buildDeviceValueCatalog, deviceValueId, writeDeviceValueCatalogToNative } from '../device-value-catalog.js'

function item(id: number, values: DeviceSearchItem['values'], compatible = true): DeviceSearchItem {
  return {
    id,
    name: `Device ${id}`,
    type: 'sensor' as DeviceSearchItem['type'],
    location: null,
    integrationId: null,
    integrationLabel: null,
    online: true,
    disabled: false,
    compatible,
    values,
  }
}

const v = (cap: string, path: string, label: string, unit: string | null = null) => ({ cap, path, label, reading: '1', unit })

describe('buildDeviceValueCatalog', () => {
  it('lists each device by id, values in the order the hub returned them, across capabilities', () => {
    const catalog = buildDeviceValueCatalog([
      item(1, [v('thermostat', 'current', 'Temperature', '°C'), v('thermostat', 'target', 'Setpoint'), v('humidity', 'value', 'Humidity')]),
    ])
    expect(catalog.devices['1']?.map((e) => e.id)).toEqual(['thermostat|current', 'thermostat|target', 'humidity|value'])
    expect(catalog.devices['1']?.[0]).toEqual({ id: 'thermostat|current', cap: 'thermostat', path: 'current', label: 'Temperature', unit: '°C', quantity: null })
    expect(catalog.devices['1']?.[1]?.unit).toBeNull()
  })

  it('keeps the measured quantity the hub declares, and null for a field that measures nothing', () => {
    const catalog = buildDeviceValueCatalog([
      item(1, [{ ...v('s', 't', 'Temperature'), quantity: 'temperature' }, v('s', 'on', 'On')]),
    ])
    expect(catalog.devices['1']?.map((e) => e.quantity)).toEqual(['temperature', null])
  })

  it('id is cap|path', () => {
    expect(deviceValueId('sensor', 'a.b')).toBe('sensor|a.b')
  })

  it('leaves out incompatible devices, devices with no value, empty labels and repeated ids', () => {
    const catalog = buildDeviceValueCatalog([
      item(1, [v('c', 'a', 'A')], false),
      item(2, []),
      item(3, [v('c', 'a', ''), v('c', 'b', 'B'), v('c', 'b', 'B again')]),
    ])
    expect(Object.keys(catalog.devices)).toEqual(['3'])
    expect(catalog.devices['3']?.map((e) => e.label)).toEqual(['B'])
  })

  it('caps one device at DEVICE_VALUES_MAX', () => {
    const many = Array.from({ length: DEVICE_VALUES_MAX + 10 }, (_, i) => v('c', `p${i}`, `P${i}`))
    expect(buildDeviceValueCatalog([item(1, many)]).devices['1']).toHaveLength(DEVICE_VALUES_MAX)
  })
})

describe('writeDeviceValueCatalogToNative', () => {
  it('hands native the JSON catalogue for the hub key', async () => {
    const write = vi.fn(async () => {})
    const ok = await writeDeviceValueCatalogToNative([item(7, [v('c', 'a', 'A')])], 'hub-1', write)
    expect(ok).toBe(true)
    expect(write).toHaveBeenCalledOnce()
    const [json, key] = write.mock.calls[0] as unknown as [string, string | null]
    expect(key).toBe('hub-1')
    expect(JSON.parse(json)).toEqual({ devices: { '7': [{ id: 'c|a', cap: 'c', path: 'a', label: 'A', unit: null, quantity: null }] } })
  })

  it('resolves false when native refuses', async () => {
    const write = vi.fn(async () => {
      throw new Error('no app group')
    })
    expect(await writeDeviceValueCatalogToNative([], null, write)).toBe(false)
  })
})
