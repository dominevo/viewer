/**
 * The saved app list is kept per language (planning#1688): the hub writes the names in the language it was asked in.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, describe, expect, it } from 'vitest'

import { parseAppInfos, type AppInfo } from '../../apps/app-catalog.js'
import { APP_LIST_STORAGE_KEY, appListTicket, forgetAppList, readAppList, writeAppList, type AppListOwner } from '../app-list-cache.js'

const owner: AppListOwner = { serverId: 'hub-a', token: `h.${Buffer.from(JSON.stringify({ userId: 'u1' })).toString('base64')}.s` }
const KEY = `${APP_LIST_STORAGE_KEY}@hub-a`
const raw = (id: string, fallback: string): Record<string, unknown> => ({
  addonId: `addon-${id}`,
  app: { id, label: { key: `apps.${id}`, fallback }, icon: { kind: 'glyph', name: 'x' }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version: '1' }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const apps = (...list: readonly Record<string, unknown>[]): readonly AppInfo[] => parseAppInfos(list) ?? []
const names = async (language: string): Promise<readonly string[] | null> => (await readAppList(owner, language))?.map((a) => a.app.label.fallback) ?? null
const save = (language: string | null, list: readonly AppInfo[]): Promise<void> => writeAppList(owner, language, list, appListTicket())

beforeEach(async () => {
  await AsyncStorage.clear()
})

describe('a list per language', () => {
  it('each language reads its own names, and one never answered has none', async () => {
    await save('en', apps(raw('series', 'Series')))
    await save('it', apps(raw('series', 'Serie')))
    expect(await names('en')).toEqual(['Series'])
    expect(await names('it')).toEqual(['Serie'])
    expect(await names('de')).toBeNull()
  })

  it('two answers written at once both stay', async () => {
    await Promise.all([save('en', apps(raw('series', 'Series'))), save('it', apps(raw('series', 'Serie')))])
    expect([await names('en'), await names('it')]).toEqual([['Series'], ['Serie']])
  })

  it('an app the hub withdrew leaves the list of every language', async () => {
    await save('en', apps(raw('series', 'Series'), raw('music', 'Music')))
    await save('it', apps(raw('music', 'Musica')))
    expect(await names('en')).toEqual(['Music'])
  })

  it('an answer whose language is not certain names nothing, but takes the withdrawn apps away', async () => {
    await save('en', apps(raw('series', 'Series'), raw('music', 'Music')))
    await save(null, apps(raw('music', 'Musica')))
    expect(await names('en')).toEqual(['Music'])
    expect(await names('it')).toBeNull()
  })

  it('forgotten while it is being written, it is not written', async () => {
    const written = save('en', apps(raw('series', 'Series')))
    await forgetAppList('hub-a')
    await written
    expect(await names('en')).toBeNull()
  })
})

describe('a list saved before languages were kept', () => {
  beforeEach(async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ userId: 'u1', apps: [raw('series', 'Series')] }))
  })

  it('is shown in any language until the hub answers, so the launcher is not empty after the update', async () => {
    expect(await names('it')).toEqual(['Series'])
    expect(await names('en')).toEqual(['Series'])
  })

  it('goes with the first answer', async () => {
    await save('it', apps(raw('series', 'Serie')))
    expect(await names('it')).toEqual(['Serie'])
    expect(await names('en')).toBeNull()
  })

  it('is somebody else\'s for another person', async () => {
    const other = { ...owner, token: `h.${Buffer.from(JSON.stringify({ userId: 'u2' })).toString('base64')}.s` }
    expect(await readAppList(other, 'en')).toBeNull()
  })
})
