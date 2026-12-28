/**
 * @vitest-environment jsdom
 *
 * The names of the apps follow the language of the app (planning#1688). The hub stub writes them in the language the app is
 * in when it is ASKED, as a hub does with the language of the request. A START is a new mount over the same storage.
 */
import { act, cleanup, waitFor } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import i18n from 'i18next'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppCatalog } from '../../apps/app-catalog.js'
import { useLanguageStore } from '../../store/language-store.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { APP_LIST_STORAGE_KEY } from '../app-list-cache.js'
import { useAppCatalog } from '../use-apps.js'

const TOKEN = `h.${Buffer.from(JSON.stringify({ userId: 'u1' })).toString('base64')}.s`
vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ server: { id: 'hub-a', serverUrl: 'http://hub.test:8080' }, token: TOKEN, sessionToken: TOKEN }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const NAMES: Readonly<Record<string, string>> = { en: 'Series', it: 'Serie' }
const raw = (fallback: string): Record<string, unknown> => ({
  addonId: 'addon-series',
  app: { id: 'series', label: { key: 'apps.series', fallback }, icon: { kind: 'glyph', name: 'x' }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version: '1' }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
let asked: string[] = []
/** The language in the person's hub profile, and whether the hub puts it before the one of the request. */
let profile: string | null = null
let profileFirst = true
const HUB = {
  'auth.me': () => ({ id: 'u1', username: 'user', isAdmin: true, ...(profile === null ? {} : { language: profile }) }),
  'apps.listApps': () => {
    asked.push(i18n.language)
    return [raw(NAMES[(profileFirst ? profile : null) ?? i18n.language] ?? '?')]
  },
}

const seen: { all: (string | null)[] } = { all: [] }
const nameIn = (catalog: AppCatalog): string | null => (catalog.status === 'answered' ? (catalog.apps[0]?.app.label.fallback ?? null) : null)
function Reader(): null {
  seen.all.push(nameIn(useAppCatalog().catalog))
  return null
}
const now = (): string | null => seen.all.at(-1) ?? null
const start = (): void => {
  cleanup()
  seen.all = []
  asked = []
  mountScreen(React.createElement(Reader), { hub: HUB })
}
const speak = async (language: 'en' | 'it'): Promise<void> => {
  await act(async () => {
    useLanguageStore.setState({ preference: language, hydrated: true, serverId: 'hub-a' })
    await i18n.changeLanguage(language)
  })
}
const settle = async (): Promise<void> => {
  await act(async () => { await new Promise((done) => setTimeout(done, 60)) })
}
const offline = (): void => setStubConnection({ state: 'disconnected', hasSystem: false })

beforeEach(async () => {
  await AsyncStorage.clear()
  resetStubConnection()
  profile = null
  profileFirst = true
  setTestPlatform('ios')
  await speak('en')
})
afterEach(async () => {
  cleanup()
  await speak('en')
})

describe('the person changes language', () => {
  it('the hub is asked again, and the app stays listed all the time', async () => {
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    seen.all = []
    await speak('it')
    await waitFor(() => expect(now()).toBe('Serie'))
    expect(asked).toEqual(['en', 'it'])
    expect(seen.all).not.toContain(null)
  })

  it('with the hub out of reach the list on screen stays, and the new names come with the hub', async () => {
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    await settle()
    offline()
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    seen.all = []
    await speak('it')
    await settle()
    expect(seen.all).not.toContain(null)
  })

  it('in a browser too', async () => {
    setTestPlatform('web')
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    await speak('it')
    await waitFor(() => expect(now()).toBe('Serie'))
  })
})

describe('a start without the hub', () => {
  const visitedInBoth = async (): Promise<void> => {
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    await speak('it')
    await waitFor(() => expect(now()).toBe('Serie'))
    await settle()
    offline()
  }

  it('shows the names of the language in use, and of no other on the way', async () => {
    await visitedInBoth()
    start()
    await waitFor(() => expect(now()).toBe('Serie'))
    expect(seen.all).not.toContain('Series')
    await speak('en')
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    expect(seen.all).not.toContain('Serie')
  })

  it('waits for the language of the person: the one of the phone is not read first', async () => {
    await visitedInBoth()
    await speak('en')
    useLanguageStore.setState({ preference: 'system', hydrated: false, serverId: null })
    start()
    await settle()
    expect(now()).toBeNull()
    await speak('it')
    await waitFor(() => expect(now()).toBe('Serie'))
    expect(seen.all).not.toContain('Series')
  })

  it('a list saved before the update opens, whatever its language', async () => {
    await AsyncStorage.setItem(`${APP_LIST_STORAGE_KEY}@hub-a`, JSON.stringify({ userId: 'u1', apps: [raw('Series')] }))
    offline()
    await speak('it')
    start()
    await waitFor(() => expect(now()).toBe('Series'))
  })
})

describe('a start without the hub, with no list in the language of the app', () => {
  it('after a change of language offline: the apps are there, in the names the phone has', async () => {
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    await settle()
    offline()
    await speak('it')
    start()
    await waitFor(() => expect(now()).toBe('Series'))
  })

  /** The hub puts the profile before the language asked for, or the other way round: the app cannot tell which. */
  it.each([['the profile first', 'Serie', true], ['the request first', 'Series', false]] as const)('a profile in another language, %s: the names received stay, and are not taken for those of a language', async (_which, name, first) => {
    profile = 'it'
    profileFirst = first
    start()
    await waitFor(() => expect(now()).toBe(name))
    await settle()
    expect(asked).toEqual(['en'])
    offline()
    start()
    await waitFor(() => expect(now()).toBe(name))
    const stored: unknown = JSON.parse((await AsyncStorage.getItem(`${APP_LIST_STORAGE_KEY}@hub-a`)) ?? '{}')
    expect(stored).toHaveProperty('lists', {})
  })

  it.each([['on a new install', false], ['after the update', true]] as const)('only the socket answered, %s: its list opens', async (_when, updated) => {
    if (updated) await AsyncStorage.setItem(`${APP_LIST_STORAGE_KEY}@hub-a`, JSON.stringify({ userId: 'u1', apps: [raw('Old name')] }))
    setStubConnection({ overHttp: false })
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    await settle()
    offline()
    start()
    await waitFor(() => expect(now()).toBe('Series'))
    expect(seen.all).not.toContain('Old name')
  })
})

describe('a plain request that is never answered', () => {
  it('gives way to the socket', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      setStubConnection({ overHttp: 'hangs' })
      start()
      await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
      expect(now()).toBeNull()
      await act(async () => { await vi.advanceTimersByTimeAsync(6_000) })
      expect(now()).toBe('Series')
    } finally {
      vi.useRealTimers()
    }
  })
})
