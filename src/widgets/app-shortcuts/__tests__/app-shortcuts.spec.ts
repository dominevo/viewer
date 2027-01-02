/**
 * What the app hands to the shortcut widget (planning#1824): the shell's apps of a list the hub ANSWERED, and nothing
 * from a saved copy or a failed read, so the widget never takes "unknown" for "no apps".
 */
import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppCatalog } from '../../../apps/app-catalog.js'
import { APP_PREFS_DEFAULTS } from '../../../apps/app-prefs.js'
import { APP_SHORTCUT_TONES, APP_SHORTCUT_TONE_BY_ID, appShortcutTone } from '../../../apps/app-shortcut-tones.js'
import { THEME } from '../../../theme/tokens.js'
import { appShortcutHandOver } from '../app-shortcuts.js'

const translate = (label: { key: string; fallback: string }): string => (label.key === 'apps.media' ? 'Media tradotto' : label.fallback)

function app(id: string, icon: unknown): Record<string, unknown> {
  return {
    addonId: `addon-${id}`,
    app: { id, label: { key: `apps.${id}`, fallback: id.toUpperCase() }, icon, entry: { kind: 'web', path: `/${id}`, auth: 'handoff' }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
  }
}

const apps = parseAppInfos([app('media', { kind: 'glyph', name: 'film' }), app('stories', { kind: 'image', asset: 'icons/app icon.png', darkAsset: 'icons/dark.png' })]) ?? []
const input = { translate, prefs: APP_PREFS_DEFAULTS, platform: 'ios', serverUrl: 'https://hub.example/', token: 'tok' }

describe('the list handed to the shortcut widget', () => {
  it('is the answered list: name, glyph key or picture address, and a tone', () => {
    const handed = appShortcutHandOver({ ...input, catalog: { status: 'answered', apps } })
    expect(handed?.apps).toEqual([
      { id: 'media', label: 'Media tradotto', icon: 'film', tone: 'heat' },
      { id: 'stories', label: 'STORIES', tone: appShortcutTone('stories'), picture: true },
    ])
    expect([...(handed?.pictures ?? [])]).toEqual([
      ['stories', { uri: 'https://hub.example/api/addon-assets/addon-stories/icons/app%20icon.png', headers: { Authorization: 'Bearer tok' } }],
    ])
  })

  it('hands over an EMPTY answered list as empty: the hub said this person may open nothing', () => {
    expect(appShortcutHandOver({ ...input, catalog: { status: 'answered', apps: [] } })).toEqual({ apps: [], pictures: new Map() })
  })

  it.each<[string, AppCatalog]>([
    ['not answered yet', { status: 'pending' }],
    ['a failed read', { status: 'unknown' }],
    ['the saved copy while the hub is asked', { status: 'answered', apps, saved: 'pending' }],
    ['the saved copy after a failed read', { status: 'answered', apps, saved: 'unknown' }],
  ])('hands over nothing for %s', (_name, catalog) => {
    expect(appShortcutHandOver({ ...input, catalog })).toBeNull()
  })
})

describe('the tone of an app', () => {
  it('is the row of the table for the apps that exist, and every tone is a fill pair both themes have', () => {
    expect(appShortcutTone('viewer')).toBe('info')
    expect(appShortcutTone('language-practice')).toBe('success')
    for (const tone of [...APP_SHORTCUT_TONES, ...Object.values(APP_SHORTCUT_TONE_BY_ID)]) {
      for (const colors of [THEME.dark, THEME.light]) {
        expect(colors[`${tone}Fill`]).toMatch(/^#/)
        expect(colors[`${tone}On`]).toMatch(/^#/)
      }
    }
    expect(new Set(APP_SHORTCUT_TONES).size).toBe(6)
  })

  it('is derived from the id for an unknown app: the same each time, and not one tone for all', () => {
    expect(appShortcutTone('net-tools')).toBe(appShortcutTone('net-tools'))
    const spread = new Set(['net-tools', 'zigbee-network', 'esphome-builder', 'homematic-ccu', 'stories', 'a', 'b', 'c'].map(appShortcutTone))
    expect(spread.size).toBeGreaterThan(2)
    // Pinned: a changed hash would recolour every placed widget.
    expect(['net-tools', 'zigbee-network', 'stories'].map(appShortcutTone)).toMatchInlineSnapshot(`
      [
        "heat",
        "warning",
        "info",
      ]
    `)
  })
})
