/**
 * The level action icon guard (planning#1417): the Swift table is held to the generated catalog and, once the types pin
 * exports it, to the hub's `LEVEL_ACTION_ICONS`. Each branch is run against a drifted input, never by editing node_modules.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkLevelActionIcons, readCatalogKeys, readSwiftTable } from '../check-level-action-icons.mjs'

const IOS = path.join(__dirname, '..', '..', 'modules/push-kit/ios')
const table = readSwiftTable(fs.readFileSync(path.join(IOS, 'WatchCore/LevelData.swift'), 'utf8'))
const catalog = readCatalogKeys(fs.readFileSync(path.join(IOS, 'Core/CatalogIcons.generated.swift'), 'utf8'))

describe('check-level-action-icons', () => {
  it('passes on the real table, the real catalog and a hub table equal to it', () => {
    expect(table.size).toBeGreaterThan(0)
    expect(checkLevelActionIcons(table, catalog, null)).toEqual([])
    expect(checkLevelActionIcons(table, catalog, Object.fromEntries(table))).toEqual([])
  })

  it('fails when a glyph the table names is missing from the catalog', () => {
    const [action, glyph] = [...table][0]
    const drifted = new Set(catalog)
    drifted.delete(glyph)
    const failures = checkLevelActionIcons(table, drifted, null)
    expect(failures).toHaveLength([...table.values()].filter((g) => g === glyph).length)
    expect(failures.join('\n')).toContain(`"${glyph}" is not in CatalogIcons.generated.swift`)
    expect(failures.join('\n')).toContain(action)
  })

  it('fails when the hub re-glyphs, adds or drops an action', () => {
    const hub = Object.fromEntries(table)
    const [first] = [...table.keys()]
    hub[first] = 'some-other-glyph'
    hub['addedByTheHub'] = 'power'
    const [second] = [...table.keys()].slice(1)
    delete hub[second]
    const text = checkLevelActionIcons(table, catalog, hub).join('\n')
    expect(text).toContain(`${first}: hub says "some-other-glyph"`)
    expect(text).toContain('addedByTheHub: hub says "power", Swift has "nothing"')
    expect(text).toContain(`${second}: in Swift, not in the hub's table`)
  })
})
