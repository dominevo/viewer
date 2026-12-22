/**
 * @vitest-environment jsdom
 *
 * An app's own catalogues: interpolation, plurals, fallback to English, language change, isolation per app.
 */
import i18next from 'i18next'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import React from 'react'

import { kitCatalogText, useKitCatalog, type KitCatalogs } from '../kit-catalog.js'

const ALPHA: KitCatalogs = {
  en: { 'alpha.title': 'Planner', 'alpha.greet': 'Hello {{name}}', 'alpha.items_one': '{{count}} item', 'alpha.items_other': '{{count}} items', 'alpha.onlyEn': 'English only' },
  it: { 'alpha.title': 'Agenda', 'alpha.greet': 'Ciao {{name}}', 'alpha.items_one': '{{count}} voce', 'alpha.items_other': '{{count}} voci' },
}
const BETA: KitCatalogs = { en: { 'alpha.title': 'Other app' }, it: { 'alpha.title': 'Altra app' } }

describe('kitCatalogText', () => {
  it('reads the language, fills slots and picks the plural form', () => {
    const it = kitCatalogText(ALPHA, 'it')
    expect(it('alpha.title')).toBe('Agenda')
    expect(it('alpha.greet', { name: 'Luca' })).toBe('Ciao Luca')
    expect(it('alpha.items', { count: 1 })).toBe('1 voce')
    expect(it('alpha.items', { count: 4 })).toBe('4 voci')
  })

  it('a regional tag reads its language, an unknown language and a missing key fall back to English, a key nobody has is the key', () => {
    expect(kitCatalogText(ALPHA, 'it-IT')('alpha.title')).toBe('Agenda')
    expect(kitCatalogText(ALPHA, 'de')('alpha.title')).toBe('Planner')
    expect(kitCatalogText(ALPHA, 'it')('alpha.onlyEn')).toBe('English only')
    expect(kitCatalogText(ALPHA, 'it')('alpha.nobody')).toBe('alpha.nobody')
  })

  it('two apps with the same key never see each other', () => {
    expect(kitCatalogText(BETA, 'it')('alpha.title')).toBe('Altra app')
    expect(kitCatalogText(ALPHA, 'it')('alpha.title')).toBe('Agenda')
  })
})

describe('kitCatalogText options', () => {
  it('vars fill slots only: lng, ns and defaultValue cannot change the lookup', () => {
    const t = kitCatalogText(ALPHA, 'it')
    expect(t('alpha.title', { lng: 'en' })).toBe('Agenda')
    expect(t('alpha.title', { ns: 'other' })).toBe('Agenda')
    expect(t('alpha.nobody', { defaultValue: 'Injected' })).toBe('alpha.nobody')
  })

  it('an empty language reads English', () => {
    expect(kitCatalogText(ALPHA, '')('alpha.title')).toBe('Planner')
  })
})

describe('useKitCatalog', () => {
  const viewer = i18next.createInstance()
  beforeAll(async () => {
    await viewer.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: {} }, it: { translation: {} } }, initAsync: false, showSupportNotice: false })
  })
  afterEach(cleanup)
  const wrapper = ({ children }: { children: React.ReactNode }): React.JSX.Element => React.createElement(I18nextProvider, { i18n: viewer }, children)

  it('follows the viewer language at runtime and keeps the same function while nothing changes', async () => {
    const view = renderHook(() => useKitCatalog(ALPHA), { wrapper })
    expect(view.result.current('alpha.title')).toBe('Planner')
    const stable = view.result.current
    view.rerender()
    expect(view.result.current).toBe(stable)
    await act(async () => {
      await viewer.changeLanguage('it')
    })
    expect(view.result.current('alpha.title')).toBe('Agenda')
  })

  it('an undefined viewer language reads English', async () => {
    const bare = i18next.createInstance()
    await bare.use(initReactI18next).init({ resources: { en: { translation: {} } }, initAsync: false, showSupportNotice: false })
    Object.defineProperty(bare, 'language', { value: undefined })
    const view = renderHook(() => useKitCatalog(ALPHA), { wrapper: ({ children }: { children: React.ReactNode }) => React.createElement(I18nextProvider, { i18n: bare }, children) })
    expect(view.result.current('alpha.title')).toBe('Planner')
  })
})
