/**
 * The designer's rules are twins of the preset trees and of constants in the Swift renderer. These specs read the
 * trees and the Swift sources and fail when they drift, so the preview never promises a layout the widget cannot draw.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DeviceType, TILE_KINDS } from '@dominevo/types/client'
import { TILE_GUARDED_COVER_ROLES, tileGuarded } from '@dominevo/types'
import { FAMILIES_OF_PLACE, typesFor, WIDGET_TYPES, type WidgetFamily, type WidgetPlace } from '../create-flow.js'

import { PALETTE_ROLES } from '../../../theme/palette-roles.js'
import {
  MULTI_MAX_ROWS,
  MULTI_ROW_LIMIT,
  OPENS_DEVICE_TYPES,
  OPENS_FAMILIES_BY_ROLE,
  OPENS_FAMILY_BY_DEVICE_TYPE,
  WIDGET_COLOR_CHOICES,
  WIDGET_UNITS,
  tapsFor,
} from '../widget-design-rules.js'
import { variantTrees } from '../widget-variant-trees.js'

const IOS = join(__dirname, '../../../../modules/push-kit/ios')
const read = (path: string): string => readFileSync(join(IOS, path), 'utf8')
const design = read('Core/WidgetDesign.swift')
const formatting = read('Core/WidgetFormatting.swift')
const palette = read('Core/PaletteCategory.swift')

/** How many values (`value` nodes) the rows tree of a list draws in a family of a place. */
function drawnRows(place: WidgetPlace, family: WidgetFamily): number {
  const tree = variantTrees(place, 'list', 'rows', { keys: ['a', 'b', 'c', 'd'], scale: null })[family]
  return (JSON.stringify(tree).match(/"kind":"value"/g) ?? []).length
}

describe('MULTI_ROW_LIMIT (the rows trees of a list widget)', () => {
  it('has the trees’ capacity for the families that draw every row', () => {
    expect(drawnRows('home', 'small')).toBe(MULTI_ROW_LIMIT.small)
    expect(drawnRows('home', 'medium')).toBe(MULTI_ROW_LIMIT.medium)
  })

  it('binds as many values as the widest tree draws', () => {
    expect(MULTI_MAX_ROWS).toBe(drawnRows('home', 'medium'))
  })
})

describe('typesFor', () => {
  it('offers a camera picture only on the home screen', () => {
    expect(typesFor('home')).toContain('camera')
    expect(typesFor('lock')).not.toContain('camera')
    expect(typesFor('watch')).not.toContain('camera')
  })

  it('offers every other type in every place, and every place has formats', () => {
    for (const place of ['home', 'lock', 'watch'] as const) {
      expect(typesFor(place).filter((t) => t !== 'camera'), place).toEqual(WIDGET_TYPES.filter((t) => t !== 'camera'))
      expect(FAMILIES_OF_PLACE[place].length).toBeGreaterThan(0)
    }
  })
})

describe('tapsFor', () => {
  it('keeps a camera picture to the camera or the app', () => {
    expect(tapsFor('camera')).toEqual(['open-camera-live', 'open-app'])
    expect(tapsFor('value')).toContain('primary-action')
  })
})

describe('WIDGET_UNITS (WidgetUnits.scales)', () => {
  it('lists only units the renderer converts', () => {
    for (const unit of WIDGET_UNITS) expect(formatting.includes(`"${unit}":`), unit).toBe(true)
  })
})

describe('which taps open the device (WidgetTapPlan / the hub tileGuarded)', () => {
  const plan = read('WatchCore/WidgetPrimaryAction.swift')

  it('runs only a tile that is runnable, asks nothing and does not need the phone', () => {
    expect(plan.includes('tile.runnable && !tile.needsConfirm && !tile.opensPhone')).toBe(true)
  })

  it('opens exactly the tiles the hub guards', () => {
    const kinds = TILE_KINDS.filter((kind) => tileGuarded({ kind, role: 'generic' }))
    expect(Object.values(OPENS_FAMILY_BY_DEVICE_TYPE).sort()).toEqual([...kinds].sort())
    expect([...OPENS_FAMILIES_BY_ROLE].sort()).toEqual([...TILE_GUARDED_COVER_ROLES].sort())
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
    expect(palette.includes('case .sensor: return .info')).toBe(true)
    // The yellow choice is a colour a person picked: it stays yellow although a light that is on is the accent (planning#1422).
    expect(design.includes('return known == .light ? .warning : known.role(state: state)')).toBe(true)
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
