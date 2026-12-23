import { describe, expect, it } from 'vitest'

import { filterAppsByDevice, type AppCatalog, type AppInfo } from '../../apps/app-catalog.js'
import { UNSUPPORTED_PORT } from '../intercom-native.js'

function app(id: string, entry: AppInfo['app']['entry']): AppInfo {
  return {
    addonId: 'a',
    app: { id, label: { key: id, fallback: id }, icon: { kind: 'glyph', name: 'layers' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
  }
}

const catalog: AppCatalog = {
  status: 'answered',
  apps: [app('viewer', { kind: 'native', route: '/cameras' }), app('intercom', { kind: 'native', route: '/intercom' })],
}

const ids = (c: AppCatalog): readonly string[] => (c.status === 'answered' ? c.apps.map((i) => i.app.id) : [])

describe('the Intercom entry in the app drawer', () => {
  it('is offered where the walkie runs', () => {
    expect(ids(filterAppsByDevice(catalog, { walkie: true }))).toEqual(['viewer', 'intercom'])
  })

  it('is left out where it cannot run (Android, web, a build with the walkie off)', () => {
    expect(ids(filterAppsByDevice(catalog, { walkie: false }))).toEqual(['viewer'])
  })

  it('follows the same rule once the hub serves it as a bundle, and leaves other bundles alone', () => {
    const bundle: AppInfo['app']['entry'] = { kind: 'rn-plugin', native: 'rn-app/x/native.js', web: 'rn-app/x/web.js', hostApi: 25, version: '1' }
    const served: AppCatalog = { status: 'answered', apps: [app('intercom', bundle), app('calendar', bundle)] }
    expect(ids(filterAppsByDevice(served, { walkie: false }))).toEqual(['calendar'])
    expect(ids(filterAppsByDevice(served, { walkie: true }))).toEqual(['intercom', 'calendar'])
  })

  it('never claims anything about a list that did not answer', () => {
    expect(filterAppsByDevice({ status: 'pending' }, { walkie: false })).toEqual({ status: 'pending' })
  })
})

describe('the port of a platform without the module', () => {
  it('answers "not supported" and never throws', async () => {
    expect(UNSUPPORTED_PORT.moduleAvailable).toBe(false)
    expect(await UNSUPPORTED_PORT.isEnabled()).toBe(false)
    expect(await UNSUPPORTED_PORT.targets()).toBeNull()
    expect(await UNSUPPORTED_PORT.start({ kind: 'group', id: 'g' })).toBe(false)
  })
})
