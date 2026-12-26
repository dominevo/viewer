import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../../..')
const WIDGETS = 'modules/push-kit/ios/Widgets'
const grid = fs.readFileSync(path.join(ROOT, WIDGETS, 'DominevoGridLayout.swift'), 'utf8')
const source = fs.readFileSync(path.join(ROOT, WIDGETS, 'DominevoDevicesWidgets.swift'), 'utf8') + '\n' + grid

/** The widget configuration intents that carry a `server` parameter, by name. */
function intentsWithServer(text: string): string[] {
  return [...text.matchAll(/struct (\w+): WidgetConfigurationIntent \{([\s\S]*?)\n\}\n/g)]
    .filter((m) => /var server:/.test(m[2] ?? ''))
    .map((m) => m[1] ?? '')
}

/** The body of a query struct. */
function queryBody(text: string, name: string): string {
  return new RegExp(`struct ${name}: [^{]*\\{([\\s\\S]*?)\\n\\}\\n`).exec(text)?.[1] ?? ''
}

describe('the devices intents are wired into the device query', () => {
  it('finds the three intents that pick a server', () => {
    expect(intentsWithServer(source).sort()).toEqual(['DeviceWidgetIntent', 'DevicesListWidgetIntent', 'DevicesWidgetIntent'])
  })

  it('reads the server in the device query for each of them', () => {
    const device = queryBody(source, 'DeviceQuery')
    for (const intent of intentsWithServer(source)) {
      expect(device, `DeviceQuery server of ${intent}`).toContain(`IntentParameterDependency<${intent}>(\\.$server)`)
    }
  })

  it('has no container filter: the search finds a container and its children (planning#1546)', () => {
    expect(source).not.toMatch(/var container:|ContainerEntity|ContainerQuery/)
  })

  it('gives a small widget the address of its device: a Link is ignored there (planning#1422)', () => {
    expect(source).toMatch(/page: LevelWidgetPage\.url\(\s*size: size\(family\), devices: devices/)
    expect(/struct LevelEntryView: View \{([\s\S]*?)\n\}\n/.exec(source)?.[1]).toContain('.widgetURL(entry.page)')
  })

  it('names no other query that depends on an intent', () => {
    const queries = [...source.matchAll(/struct (\w+): [^{]*EntityQuery/g)].map((m) => m[1]).sort()
    const dependent = queries.filter((name) => queryBody(source, name ?? '').includes('IntentParameterDependency'))
    expect(dependent).toEqual(['DeviceQuery', 'GridLayoutQuery'])
  })

  it('reads the server of the grid widget in the layout query, and only that widget has a layout', () => {
    expect(queryBody(source, 'GridLayoutQuery')).toContain('IntentParameterDependency<DevicesWidgetIntent>(\\.$server)')
    const withLayout = [...source.matchAll(/struct (\w+): WidgetConfigurationIntent \{([\s\S]*?)\n\}\n/g)]
      .filter((m) => /var layout:/.test(m[2] ?? ''))
      .map((m) => m[1])
    expect(withLayout).toEqual(['DevicesWidgetIntent'])
  })
})
