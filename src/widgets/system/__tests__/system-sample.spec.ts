/** The preview and the widget are one drawing (planning#1667): the same icons and the same colours. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { previewSize } from '../../designer/WidgetFamilyPreview.js'
import { accessorySample, homeSample, type SampleRow, type SampleTile } from '../system-sample.js'
import { SYSTEM_ICONS, SYSTEM_VIEWS } from '../system-widget.js'

const CORE = join(__dirname, '../../../../modules/push-kit/ios/Core')
const FACES = readFileSync(join(CORE, 'SystemFaces.swift'), 'utf8')
const ANSWERS = readFileSync(join(CORE, 'SystemAnswers.swift'), 'utf8')
const ACCESSORY = readFileSync(join(CORE, 'SystemFacesAccessory.swift'), 'utf8')
const t = (key: string): string => key

/** `case .a, .b: return "icon"` of the `icon` of a Swift type. */
function swiftIcons(type: string): Readonly<Record<string, string>> {
  const body = new RegExp(`extension ${type} \\{\\s+var icon: String \\{([\\s\\S]*?)\\n  \\}`).exec(FACES)?.[1] ?? ''
  return Object.fromEntries(
    [...body.matchAll(/case ([^:]+): return "([^"]+)"/g)].flatMap(([, cases = '', icon = '']) => cases.split(', ').map((name) => [name.slice(1), icon])),
  )
}

const rowsOf = (view: 'batteries' | 'consumables' | 'offline' | 'recordings'): readonly SampleRow[] =>
  homeSample(view, 'medium', t).blocks.flatMap((block) => (block.kind === 'rows' ? block.rows : []))
const tiles = (): readonly SampleTile[] => homeSample('summary', 'medium', t).blocks.flatMap((block) => (block.kind === 'tiles' ? block.tiles : []))

describe('the icons', () => {
  it('of the views are those of the widget', () => {
    expect(Object.keys(swiftIcons('SystemView'))).toHaveLength(SYSTEM_VIEWS.length)
    expect(SYSTEM_ICONS).toEqual(swiftIcons('SystemView'))
  })

  it('of the summary are those of the widget, in its order', () => {
    const icons = swiftIcons('SystemPartKind')
    const order = /enum SystemPartKind[^{]*\{\s+case (.+)/.exec(ANSWERS)?.[1]?.split(', ') ?? []
    expect(order).toHaveLength(6)
    expect(tiles().map((tile) => tile.icon)).toEqual(order.map((part) => icons[part]))
  })

  it('of the cluster circle is the one of the widget', () => {
    const circle = /\? SystemView\.cluster\.icon : "([^"]+)"/.exec(ACCESSORY)?.[1]
    expect(accessorySample('cluster', t).icon).toBe(circle)
  })
})

describe('the colours', () => {
  it('a low battery and a consumable to change are amber, an offline device is red', () => {
    expect(new Set(rowsOf('batteries').map((row) => row.tone))).toEqual(new Set(['warning']))
    expect(new Set(rowsOf('consumables').map((row) => row.tone))).toEqual(new Set(['warning']))
    expect(new Set(rowsOf('offline').map((row) => row.tone))).toEqual(new Set(['danger']))
  })

  it('no update is green', () => {
    expect(tiles().find((tile) => tile.icon === 'download')).toMatchObject({ value: '0', tone: 'success' })
  })

  it('the days a camera keeps are grey, a stopped one is red', () => {
    expect(rowsOf('recordings').map((row) => row.tone)).toEqual(['muted', 'muted', 'danger', 'muted', 'muted', 'muted', 'muted'])
  })

  it('the icon in the title has the colour of a device list, and is grey elsewhere', () => {
    expect((['batteries', 'consumables', 'offline'] as const).map((view) => homeSample(view, 'small', t).iconTone)).toEqual(['warning', 'warning', 'danger'])
    expect((['attention', 'summary', 'cluster', 'recordings'] as const).map((view) => homeSample(view, 'large', t).iconTone)).toEqual(['muted', 'muted', 'muted', 'muted'])
  })
})

describe('how many are on', () => {
  it.each([['cluster', 'nodesOnOf'], ['recordings', 'camerasRecordOf']] as const)('%s says it in grey beside its title, and as its figure in the small square', (view, words) => {
    expect(homeSample(view, 'medium', t)).toMatchObject({ note: `native.widget.system.${words}` })
    expect(homeSample(view, 'medium', t)).not.toHaveProperty('total')
    expect(homeSample(view, 'small', t)).not.toHaveProperty('note')
  })

  it('has the colour of the widget in the circle', () => {
    expect((['batteries', 'offline', 'cluster', 'recordings', 'storage'] as const).map((view) => accessorySample(view, t).tone)).toEqual(['warning', 'danger', 'danger', 'warning', 'warning'])
  })
})

describe('the sizes', () => {
  it('the large square stands beside the others, as wide as the medium one', () => {
    expect(previewSize('home', 'large')).toEqual({ width: 329, height: 345 })
    expect(previewSize('lock', 'large')).toBeUndefined()
  })
})
