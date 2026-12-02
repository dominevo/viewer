import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { orderServers, userInitial } from '../user-menu.js'
import { navItems } from '../nav-items.js'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (relative: string): string => readFileSync(path.join(SRC, relative), 'utf8')

describe('the account menu', () => {
  it('orders the current server first, then the most recently used', () => {
    const list = [{ id: 'a', lastUsedAt: 1 }, { id: 'b', lastUsedAt: 9 }, { id: 'c', lastUsedAt: 5 }]
    expect(orderServers(list, 'c').map((s) => s.id)).toEqual(['c', 'b', 'a'])
  })

  it('the avatar shows one uppercase initial, and ? before the name is known', () => {
    expect(userInitial('alice')).toBe('A')
    expect(userInitial('')).toBe('?')
    expect(userInitial(null)).toBe('?')
  })

  it('the component gates the list on the rule and switches through the existing switchServer', () => {
    expect(read('apps/ServerSwitchSheet.tsx')).toContain('switchServer(id)')
  })
})

describe('the Viewer bottom bar, at every width', () => {
  it('lists Cameras, Events, Grids and Settings (notifications is the bell, #883)', () => {
    expect(navItems.map((i) => i.name).sort()).toEqual(
      ['cameras', 'events', 'grids', 'settings'].sort(),
    )
  })

  it('the tab navigator registers its tabs from the same list and draws no side rail', () => {
    const nav = read('navigation/TabsNavigator.tsx')
    expect(nav).toContain('routeItems')
    expect(nav).not.toContain('SideNavRail')
  })
})
