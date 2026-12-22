import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../../..')
const WIDGETS = 'modules/push-kit/ios/Widgets'
const grid = fs.readFileSync(path.join(ROOT, WIDGETS, 'DominevoGridLayout.swift'), 'utf8')
const source = fs.readFileSync(path.join(ROOT, WIDGETS, 'DominevoDevicesWidgets.swift'), 'utf8') + '\n' + grid

/** The widget configuration intents that carry a `server` and a `container` parameter, by name. */
function intentsWithServerAndContainer(text: string): string[] {
  return [...text.matchAll(/struct (\w+): WidgetConfigurationIntent \{([\s\S]*?)\n\}\n/g)]
    .filter((m) => /var server:/.test(m[2] ?? '') && /var container:/.test(m[2] ?? ''))
    .map((m) => m[1] ?? '')
}

/** The body of a query struct. */
function queryBody(text: string, name: string): string {
  return new RegExp(`struct ${name}: [^{]*\\{([\\s\\S]*?)\\n\\}\\n`).exec(text)?.[1] ?? ''
}

describe('the devices intents are wired into the container and device queries', () => {
  it('finds the three intents that pick a server and a container', () => {
    expect(intentsWithServerAndContainer(source).sort()).toEqual(['DeviceWidgetIntent', 'DevicesListWidgetIntent', 'DevicesWidgetIntent'])
  })

  it('reads the server in the container query, and the server and the container in the device query, for each of them', () => {
    const container = queryBody(source, 'ContainerQuery')
    const device = queryBody(source, 'DeviceQuery')
    for (const intent of intentsWithServerAndContainer(source)) {
      expect(container, `ContainerQuery server of ${intent}`).toContain(`IntentParameterDependency<${intent}>(\\.$server)`)
      expect(device, `DeviceQuery server of ${intent}`).toContain(`IntentParameterDependency<${intent}>(\\.$server)`)
      expect(device, `DeviceQuery container of ${intent}`).toContain(`IntentParameterDependency<${intent}>(\\.$container)`)
    }
  })

  it('names no other query that depends on an intent', () => {
    const queries = [...source.matchAll(/struct (\w+): [^{]*EntityQuery/g)].map((m) => m[1]).sort()
    const dependent = queries.filter((name) => queryBody(source, name ?? '').includes('IntentParameterDependency'))
    expect(dependent).toEqual(['ContainerQuery', 'DeviceQuery', 'GridLayoutQuery'])
  })

  it('reads the server of the grid widget in the layout query, and only that widget has a layout', () => {
    expect(queryBody(source, 'GridLayoutQuery')).toContain('IntentParameterDependency<DevicesWidgetIntent>(\\.$server)')
    const withLayout = [...source.matchAll(/struct (\w+): WidgetConfigurationIntent \{([\s\S]*?)\n\}\n/g)]
      .filter((m) => /var layout:/.test(m[2] ?? ''))
      .map((m) => m[1])
    expect(withLayout).toEqual(['DevicesWidgetIntent'])
  })
})
