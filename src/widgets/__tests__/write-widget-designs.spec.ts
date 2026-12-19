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
import { parseWidgetDesigns, useWidgetDesignsStore } from '../../store/widget-designs-store.js'
import { buildAccountSections } from '../../account/account-sections.js'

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

  it('never hands native an invalid list, the old draft shape included', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    for (const bad of [[oldDraft], [{ ...gauge, version: 2 }], [{ ...gauge, template: 'clock' }], 'x', null]) {
      expect(await writeWidgetDesignsToNative(bad, 'hub-a', write)).toBe(false)
    }
    expect(write).not.toHaveBeenCalled()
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

describe('the viewer.widgets account section', () => {
  const widgets = () => {
    const found = buildAccountSections().find((s) => s.namespace === WIDGETS_PREFERENCE_NAMESPACE)
    if (found === undefined) throw new Error('no viewer.widgets section')
    return found
  }

  it('adopts a published list, keeps the last valid one on the old draft', () => {
    useWidgetDesignsStore.setState({ designs: [], hydrated: true, serverId: 'hub-a' })
    widgets().apply([gauge])
    expect(useWidgetDesignsStore.getState().designs).toEqual([gauge])
    expect(widgets().read()).toEqual([gauge])
    widgets().apply([oldDraft])
    expect(useWidgetDesignsStore.getState().designs).toEqual([gauge])
  })
})

describe('the store boundary', () => {
  it('adopts a valid list and refuses the old draft shape', () => {
    expect(parseWidgetDesigns([gauge])).toEqual([gauge])
    expect(parseWidgetDesigns([oldDraft])).toBeNull()
    expect(parseWidgetDesigns({ designs: [gauge] })).toBeNull()
  })
})
