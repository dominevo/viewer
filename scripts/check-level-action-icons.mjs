/**
 * Guard for the level action icon table (planning#1417): `LevelActionIcons.keys` in
 * `modules/push-kit/ios/WatchCore/LevelData.swift` mirrors the hub's `LEVEL_ACTION_ICONS` (`@dominevo/types`, device/tile/
 * level-icons). It is the one table of that kind in Swift, so this check holds it to the two things that can be checked:
 *
 *  1. every glyph it names is a key of the generated native catalog (`CatalogIcons.generated.swift`), so a button never draws
 *     an icon the catalog lacks;
 *  2. when the installed `@dominevo/types` exports `LEVEL_ACTION_ICONS`, the table equals it exactly (an action added,
 *     removed or re-glyphed on the hub fails here until the Swift table follows).
 *
 * Interim: the installed types version may not export the table yet. Then (2) is skipped, loudly, and the table must be
 * generated from the export (a generator beside `generate-catalog-icons.mjs`) as soon as the pin carries it.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const IOS = path.join(ROOT, 'modules/push-kit/ios')

const swift = fs.readFileSync(path.join(IOS, 'WatchCore/LevelData.swift'), 'utf8')
const block = /private static let keys: \[String: String\] = \[([\s\S]*?)\n  \]/.exec(swift)
if (!block) throw new Error('LevelActionIcons.keys not found in LevelData.swift')
const table = new Map([...block[1].matchAll(/"([A-Za-z]+)": "([a-z0-9-]+)"/g)].map((m) => [m[1], m[2]]))
if (table.size === 0) throw new Error('LevelActionIcons.keys is empty')

const failures = []
const catalog = fs.readFileSync(path.join(IOS, 'Core/CatalogIcons.generated.swift'), 'utf8')
for (const [action, glyph] of table) {
  if (!catalog.includes(`"${glyph}":`)) failures.push(`${action}: glyph "${glyph}" is not in CatalogIcons.generated.swift`)
}

const types = await import('@dominevo/types')
if (types.LEVEL_ACTION_ICONS) {
  const hub = new Map(Object.entries(types.LEVEL_ACTION_ICONS))
  for (const [action, glyph] of hub) {
    if (table.get(action) !== glyph) failures.push(`${action}: hub says "${glyph}", Swift has "${table.get(action) ?? 'nothing'}"`)
  }
  for (const action of table.keys()) if (!hub.has(action)) failures.push(`${action}: in Swift, not in the hub's table`)
} else {
  console.warn('check-level-action-icons: the installed @dominevo/types has no LEVEL_ACTION_ICONS; hub comparison skipped')
}

if (failures.length > 0) {
  console.error(failures.map((line) => `check-level-action-icons: ${line}`).join('\n'))
  process.exit(1)
}
console.log(`check-level-action-icons: ${table.size} actions ok`)
