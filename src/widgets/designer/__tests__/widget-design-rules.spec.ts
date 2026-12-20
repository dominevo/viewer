/**
 * The designer's rules are twins of the preset trees and of constants in the Swift renderer. These specs read the
 * trees and the Swift sources and fail when they drift, so the preview never promises a layout the widget cannot draw.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DeviceType } from '@dominevo/types/client'
import { WIDGET_FAMILIES, WIDGET_TEMPLATES, type WidgetFamily } from '../widget-templates.js'

import { PALETTE_ROLES } from '../../../theme/palette-roles.js'
import {
  MULTI_MAX_ROWS,
  MULTI_ROW_LIMIT,
  OPENS_DEVICE_TYPES,
  OPENS_FAMILIES_BY_ROLE,
  OPENS_FAMILY_BY_DEVICE_TYPE,
  WIDGET_COLOR_CHOICES,
  WIDGET_UNITS,
  familiesFor,
  tapsFor,
} from '../widget-design-rules.js'
import { treesFor } from '../widget-preset-trees.js'

const IOS = join(__dirname, '../../../../modules/push-kit/ios')
const read = (path: string): string => readFileSync(join(IOS, path), 'utf8')
const design = read('Core/WidgetDesign.swift')
const formatting = read('Core/WidgetFormatting.swift')
const palette = read('Core/PaletteCategory.swift')

/** How many values (`value` nodes) a preset tree of `multi` draws in a family. */
function drawnRows(family: WidgetFamily): number {
  const tree = treesFor('multi', ['a', 'b', 'c', 'd'])[family]
  return (JSON.stringify(tree).match(/"kind":"value"/g) ?? []).length
}

describe('MULTI_ROW_LIMIT (the preset trees of a multi widget)', () => {
  it('has the trees’ capacity for every family it is offered in', () => {
    for (const family of familiesFor('multi').filter((f) => f !== 'accessoryCorner')) expect(drawnRows(family), family).toBe(MULTI_ROW_LIMIT[family])
  })

  it('binds as many values as the widest tree draws', () => {
    expect(MULTI_MAX_ROWS).toBe(drawnRows('medium'))
  })
})

describe('familiesFor', () => {
  it('offers a camera picture only in the families that draw it', () => {
    expect(Object.keys(treesFor('camera-snapshot', ['cam']))).toEqual(familiesFor('camera-snapshot'))
  })

  it('offers a several-values widget only where two rows fit', () => {
    expect(familiesFor('multi')).toEqual(['small', 'medium', 'accessoryRectangular', 'accessoryInline', 'accessoryCorner'])
    expect(familiesFor('multi')).not.toContain('accessoryCircular')
  })

  it('offers every other template everywhere', () => {
    for (const template of WIDGET_TEMPLATES.filter((t) => t !== 'camera-snapshot' && t !== 'multi')) {
      expect(familiesFor(template), template).toEqual(WIDGET_FAMILIES)
    }
  })
})

describe('tapsFor', () => {
  it('keeps a camera picture to the camera or the app', () => {
    expect(tapsFor('camera-snapshot')).toEqual(['open-camera-live', 'open-app'])
    expect(tapsFor('value')).toContain('primary-action')
  })
})

describe('WIDGET_UNITS (WidgetUnits.scales)', () => {
  it('lists only units the renderer converts', () => {
    for (const unit of WIDGET_UNITS) expect(formatting.includes(`"${unit}":`), unit).toBe(true)
  })
})

describe('which taps open the device (WidgetTapPlan / ControlGlyph.guardedFamilies)', () => {
  const grid = read('Core/ControlGrid.swift')
  const plan = read('WatchCore/WidgetPrimaryAction.swift')

  it('runs only a tile that is runnable, asks nothing and does not need the phone', () => {
    expect(plan.includes('tile.runnable && !tile.needsConfirm && !tile.opensPhone')).toBe(true)
  })

  it('opens exactly the families Swift guards', () => {
    const swift = /guardedFamilies: Set<String> = \[([^\]]*)\]/.exec(grid)?.[1] ?? ''
    const guarded = swift.split(',').map((w) => w.trim().replace(/"/g, '')).filter((w) => w !== '').sort()
    const ours = [...Object.values(OPENS_FAMILY_BY_DEVICE_TYPE), ...OPENS_FAMILIES_BY_ROLE].sort()
    expect(ours).toEqual(guarded)
  })

  it('lists the device types of those families', () => {
    expect([...OPENS_DEVICE_TYPES].sort()).toEqual(['alarm-panel', 'lock'])
    expect(OPENS_DEVICE_TYPES.every((type) => (Object.values(DeviceType) as string[]).includes(type))).toBe(true)
  })
})

describe('palette roles', () => {
  it('names the roles the renderer knows (PaletteRole.named)', () => {
    for (const role of PALETTE_ROLES) expect(design.includes(`case "${role}": return .${role}`), role).toBe(true)
  })

  it('paints each colour choice with the role the renderer resolves it to', () => {
    const resolved: Readonly<Record<string, string>> = {
      accent: 'primary',
      live: 'live',
      info: 'info',
      secured: 'success',
      warning: 'warning',
    }
    for (const choice of WIDGET_COLOR_CHOICES) expect(choice.role, choice.id).toBe(resolved[choice.id])
    // The words the choices store resolve in Swift: a named role, or a category word.
    expect(design.includes('case "live": return .live')).toBe(true)
    expect(palette.includes('case "sensor", "sensor-binary", "sensor-measurement": return .sensor')).toBe(true)
    expect(palette.includes('case "lock", "gate", "garage", "alarm": return .lock')).toBe(true)
    expect(palette.includes('case "light": return .light')).toBe(true)
    expect(palette.includes('case .sensor, .plug, .cover: return .info')).toBe(true)
    expect(palette.includes('case .light: return .warning')).toBe(true)
  })
})

describe('the gauge arc (GaugeArc.sweep)', () => {
  it('sweeps the same angle in the preview as the Swift host draws', () => {
    const swift = /static let sweep: Double = (\d+)/.exec(read('WidgetViews/WidgetDesignView.swift'))?.[1]
    const preview = /const ARC_SWEEP = (\d+)/.exec(readFileSync(join(__dirname, '../WidgetFamilyPreview.tsx'), 'utf8'))?.[1]
    expect(swift).toBeDefined()
    expect(preview).toBe(swift)
  })
})
