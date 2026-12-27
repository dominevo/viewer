/**
 * What reaches native `writeWidgetDesigns` (planning#1353): only the PARSED
 * published `WidgetDesignList`, and the Swift side reads the same fixture the
 * published schema accepts.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { WIDGETS_PREFERENCE_NAMESPACE, WIDGET_VALUE_BATCH_MAX } from '@dominevo/types/client'
import { widgetDesignsJson, writeWidgetDesignsToNative } from '../write-widget-designs.js'
import { designFromDraft, listWithDesign, newDraft } from '../designer/widget-draft.js'
import { WIDGET_DESIGNS_MAX, useWidgetDesignsStore, validDesigns } from '../../store/widget-designs-store.js'
import { buildAccountSections } from '../../account/account-sections.js'
import { createAccountSettingsSync } from '../../account/account-settings-sync.js'
import { createMemoryAccountPort } from '../../account/memory-account-port.js'

const IOS = join(__dirname, '../../../modules/push-kit/ios')

const gauge = designFromDraft({
  ...newDraft('w-1', 'home', 'gauge'),
  name: 'Battery',
  bindings: [{ key: 'main', deviceId: 101, path: 'value' }],
})

/** The pre-v1 draft: template camelCase, bindings as a map, no per-design version. */
const oldDraft = {
  id: 'w-1',
  name: 'Battery',
  families: ['systemSmall'],
  template: 'deviceState',
  bindings: { primary: { deviceId: 101 } },
}

/** The v1 shape the app wrote before the engine: native refuses it, so it never goes there. */
const v1 = { version: 1, id: 'w-v1', name: 'Old', families: ['small'], template: 'gauge', bindings: [{ key: 'main', deviceId: 1 }] }

describe('every design the designer writes', () => {
  it.each(['control', 'value', 'gauge', 'list', 'camera'] as const)('%s is a v2 list element', (type) => {
    const design = designFromDraft({ ...newDraft('w', 'home', type), name: 'N', bindings: [{ key: 'main', deviceId: 3 }, { key: 'main', deviceId: 4 }] })
    expect(JSON.parse(widgetDesignsJson([design], []))).toEqual({ designs: [design] })
  })
})

describe('the native value batch ceiling', () => {
  it('is the published WIDGET_VALUE_BATCH_MAX, not a local copy', () => {
    const swift = readFileSync(join(IOS, 'Core/WidgetValueWire.swift'), 'utf8')
    const declared = /static let batchMax = (\d+)/.exec(swift)?.[1]
    expect(Number(declared)).toBe(WIDGET_VALUE_BATCH_MAX)
  })
})

describe('writeWidgetDesignsToNative', () => {
  it('hands native the v2 list under the hub key', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    expect(await writeWidgetDesignsToNative([gauge], 'hub-a', write, [])).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
    const [json, hubKey] = write.mock.calls[0]
    expect(hubKey).toBe('hub-a')
    expect(JSON.parse(json)).toEqual({ designs: [gauge] })
  })

  it('hands native only the valid designs; a design this build cannot read never reaches it', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    for (const bad of [[oldDraft], [v1], [{ ...gauge, tap: 'dance' }], 'x', null]) {
      expect(await writeWidgetDesignsToNative(bad, 'hub-a', write, [])).toBe(true)
      expect(JSON.parse(write.mock.calls.at(-1)?.[0])).toEqual({ designs: [] })
    }
    expect(await writeWidgetDesignsToNative([oldDraft, v1, gauge], 'hub-a', write, [])).toBe(true)
    expect(JSON.parse(write.mock.calls.at(-1)?.[0])).toEqual({ designs: [gauge] })
  })

  it('reports a native refusal instead of throwing', async () => {
    const write = vi.fn().mockRejectedValue(new Error('ERR_WIDGET_DESIGNS_DECODE'))
    expect(await writeWidgetDesignsToNative([gauge], 'hub-a', write, [])).toBe(false)
  })

})

describe('the viewer.widgets section through the sync ENGINE', () => {
  const HUB = 'hub-a'
  const newer = { ...gauge, id: 'w-2', version: 3 }
  const unreadable = { ...gauge, id: 'w-3', tap: 'dance' }

  function engine() {
    const section = buildAccountSections().find((s) => s.namespace === WIDGETS_PREFERENCE_NAMESPACE)
    if (section === undefined) throw new Error('no viewer.widgets section')
    const port = createMemoryAccountPort()
    const map = new Map<string, string>()
    const sync = createAccountSettingsSync({
      port,
      sections: [section],
      storage: { getItem: async (k) => map.get(k) ?? null, setItem: async (k, v) => void map.set(k, v) },
      debounceMs: 0,
    })
    useWidgetDesignsStore.setState({ raw: undefined, hydrated: true, serverId: HUB })
    return { port, sync }
  }

  it('never writes a trimmed list over a hub row this build only partly understands, and native gets the valid designs', async () => {
    const { port, sync } = engine()
    const row = [gauge, newer, unreadable]
    port.writeAsAnotherDevice(WIDGETS_PREFERENCE_NAMESPACE, { designs: row })
    await sync.start(HUB)
    await sync.poll()
    await sync.flush()
    expect(port.calls.filter((c) => c.startsWith('put'))).toEqual([])
    expect(port.row(WIDGETS_PREFERENCE_NAMESPACE)?.value).toEqual({ designs: row })
    const write = vi.fn().mockResolvedValue(undefined)
    await writeWidgetDesignsToNative(useWidgetDesignsStore.getState().raw, HUB, write, [])
    expect(JSON.parse(write.mock.calls[0][0])).toEqual({ designs: [gauge] })
  })

  it('a designer save is pushed to the hub with every entry this build cannot read left as it was', async () => {
    const { port, sync } = engine()
    port.writeAsAnotherDevice(WIDGETS_PREFERENCE_NAMESPACE, { designs: [gauge, newer] })
    await sync.start(HUB)
    await sync.poll()
    const renamed = { ...gauge, name: 'Renamed' }
    useWidgetDesignsStore.getState().setDesigns(listWithDesign(useWidgetDesignsStore.getState().raw, renamed))
    await sync.flush()
    expect(port.calls.filter((c) => c.startsWith('put'))).toHaveLength(1)
    expect(port.row(WIDGETS_PREFERENCE_NAMESPACE)?.value).toEqual({ designs: [renamed, newer] })
  })

  it('first contact with no row makes no put', async () => {
    const { port, sync } = engine()
    await sync.start(HUB)
    await sync.poll()
    await sync.flush()
    expect(port.calls.filter((c) => c.startsWith('put'))).toEqual([])
    expect(port.row(WIDGETS_PREFERENCE_NAMESPACE)).toBeUndefined()
  })
})

describe('validDesigns reads the place through the published schema', () => {
  it('a design keeps the place it was written with', () => {
    expect(validDesigns([{ ...gauge, place: 'watch' }]).designs[0]).toHaveProperty('place', 'watch')
  })
  it('a saved design without a place is a Home design, an unknown place is dropped', () => {
    const { place: _place, ...unplaced } = gauge
    expect(validDesigns([unplaced]).designs[0]).toHaveProperty('place', 'home')
    expect(validDesigns([{ ...gauge, place: 'tv' }]).designs).toHaveLength(0)
  })
})

describe('validDesigns', () => {
  it('keeps the valid designs, counts the rest, and refuses the old draft shape', () => {
    expect(validDesigns([gauge, oldDraft, v1])).toEqual({ designs: [gauge], dropped: 2 })
    expect(validDesigns({ designs: [gauge] }).designs).toEqual([])
    expect(validDesigns(undefined)).toEqual({ designs: [], dropped: 0 })
  })

  it('hands native the parsed design: a field this build does not know is left out, the design is kept', () => {
    const out = validDesigns([{ ...gauge, futureField: 1 }])
    expect(out).toEqual({ designs: [gauge], dropped: 0 })
    expect(out.designs[0]).not.toHaveProperty('futureField')
  })

  it('caps the list at the published maximum', () => {
    const many = Array.from({ length: WIDGET_DESIGNS_MAX + 1 }, (_, i) => ({ ...gauge, id: `w-${i}` }))
    const out = validDesigns(many)
    expect(out.designs).toHaveLength(WIDGET_DESIGNS_MAX)
    expect(out.dropped).toBe(1)
  })
})
