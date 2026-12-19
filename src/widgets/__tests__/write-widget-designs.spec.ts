/**
 * What reaches native `writeWidgetDesigns` (planning#1353): only the PARSED
 * published `WidgetDesignList`, and the Swift side reads the same fixture the
 * published schema accepts.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  WIDGETS_PREFERENCE_NAMESPACE,
  WIDGET_TEMPLATES,
  WIDGET_VALUE_BATCH_MAX,
  WidgetDesignListSchema,
} from '@dominevo/types/client'
import { widgetDesignsJson, writeWidgetDesignsToNative } from '../write-widget-designs.js'
import { listWithDesign } from '../designer/widget-draft.js'
import { WIDGET_DESIGNS_MAX, useWidgetDesignsStore, validDesigns } from '../../store/widget-designs-store.js'
import { buildAccountSections } from '../../account/account-sections.js'
import { createAccountSettingsSync } from '../../account/account-settings-sync.js'
import { createMemoryAccountPort } from '../../account/memory-account-port.js'

const IOS = join(__dirname, '../../../modules/push-kit/ios')
const fixture: unknown = JSON.parse(readFileSync(join(IOS, 'Tests/Fixtures/widget-designs-v1.json'), 'utf8'))

const gauge = {
  version: 1,
  id: 'w-1',
  name: 'Battery',
  families: ['small'],
  template: 'gauge',
  bindings: [{ key: 'main', deviceId: 101, path: 'value' }],
} as const

/** The pre-v1 draft: template camelCase, bindings as a map, no per-design version. */
const oldDraft = {
  id: 'w-1',
  name: 'Battery',
  families: ['systemSmall'],
  template: 'deviceState',
  bindings: { primary: { deviceId: 101 } },
}

describe('the fixture the Swift decoder reads', () => {
  it('is accepted by the published schema and covers every template', () => {
    const list = WidgetDesignListSchema.parse(fixture)
    expect(new Set(list.designs.map((d) => d.template))).toEqual(new Set(WIDGET_TEMPLATES))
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
  it('hands native the PARSED list: a field the schema does not know is stripped', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const designs = [{ ...gauge, stray: 'not part of v1' }]
    expect(await writeWidgetDesignsToNative(designs, 'hub-a', write)).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
    const [json, hubKey] = write.mock.calls[0]
    expect(hubKey).toBe('hub-a')
    expect(JSON.parse(json)).toEqual({ designs: [gauge] })
  })

  it('hands native only the valid designs; a design this build cannot read never reaches it', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    for (const bad of [[oldDraft], [{ ...gauge, version: 2 }], [{ ...gauge, template: 'clock' }], 'x', null]) {
      expect(await writeWidgetDesignsToNative(bad, 'hub-a', write)).toBe(true)
      expect(JSON.parse(write.mock.calls.at(-1)?.[0])).toEqual({ designs: [] })
    }
    expect(await writeWidgetDesignsToNative([oldDraft, gauge], 'hub-a', write)).toBe(true)
    expect(JSON.parse(write.mock.calls.at(-1)?.[0])).toEqual({ designs: [gauge] })
  })

  it('reports a native refusal instead of throwing', async () => {
    const write = vi.fn().mockRejectedValue(new Error('ERR_WIDGET_DESIGNS_DECODE'))
    expect(await writeWidgetDesignsToNative([gauge], 'hub-a', write)).toBe(false)
  })

  it('serialises the fixture unchanged', () => {
    const json = widgetDesignsJson(WidgetDesignListSchema.parse(fixture).designs)
    expect(JSON.parse(json ?? 'null')).toEqual(fixture)
  })
})

describe('the viewer.widgets section through the sync ENGINE', () => {
  const HUB = 'hub-a'
  const newer = { ...gauge, id: 'w-2', version: 2 }
  const unknownTemplate = { ...gauge, id: 'w-3', template: 'clock' }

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
    const row = [gauge, newer, unknownTemplate]
    port.writeAsAnotherDevice(WIDGETS_PREFERENCE_NAMESPACE, { designs: row })
    await sync.start(HUB)
    await sync.poll()
    await sync.flush()
    expect(port.calls.filter((c) => c.startsWith('put'))).toEqual([])
    expect(port.row(WIDGETS_PREFERENCE_NAMESPACE)?.value).toEqual({ designs: row })
    const write = vi.fn().mockResolvedValue(undefined)
    await writeWidgetDesignsToNative(useWidgetDesignsStore.getState().raw, HUB, write)
    expect(JSON.parse(write.mock.calls[0][0])).toEqual({ designs: [gauge] })
  })

  it('a designer save is pushed to the hub with every entry this build cannot read left as it was', async () => {
    const { port, sync } = engine()
    port.writeAsAnotherDevice(WIDGETS_PREFERENCE_NAMESPACE, { designs: [gauge, newer] })
    await sync.start(HUB)
    await sync.poll()
    const renamed = { ...gauge, name: 'Renamed', bindings: [{ ...gauge.bindings[0], label: 'Kept' }] }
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

describe('validDesigns', () => {
  it('keeps the valid designs, counts the rest, and refuses the old draft shape', () => {
    expect(validDesigns([gauge, oldDraft])).toEqual({ designs: [gauge], dropped: 1 })
    expect(validDesigns({ designs: [gauge] }).designs).toEqual([])
    expect(validDesigns(undefined)).toEqual({ designs: [], dropped: 0 })
  })

  it('caps the list at the published maximum', () => {
    const many = Array.from({ length: WIDGET_DESIGNS_MAX + 1 }, (_, i) => ({ ...gauge, id: `w-${i}` }))
    const out = validDesigns(many)
    expect(out.designs).toHaveLength(WIDGET_DESIGNS_MAX)
    expect(out.dropped).toBe(1)
  })
})
