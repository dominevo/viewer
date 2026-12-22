/**
 * kit-catalog — an app's own texts (host API 25, planning#1475).
 *
 * `useT` resolves through the viewer's catalog, so a bundle's Italian exists only when the viewer holds the same
 * keys. A bundle that carries its own `en` / `it` catalogues hands them here instead: they live in a private
 * i18next instance, one per catalogues object, so two bundles (or the viewer) never see each other's keys. The
 * language is the one the viewer speaks and follows it at runtime; a key the language lacks falls back to English,
 * and a key nobody has answers the key itself.
 */
import i18next, { type i18n as I18n } from 'i18next'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type { KitTextVars } from './kit-text.js'

/** One language's texts: a flat map of key to text (`{{name}}` slots; `key_one` / `key_other` plural forms). */
export type KitCatalog = Readonly<Record<string, string>>

/** The catalogues an app carries, by language code; English is required, it is the fallback. */
export type KitCatalogs = { readonly en: KitCatalog } & Readonly<Record<string, KitCatalog>>

/** `(key, vars?) => string`: the text of `key` in the app's language; a `count` in `vars` picks the plural form. */
export type KitCatalogText = (key: string, vars?: KitTextVars) => string

/** One private instance per catalogues object: texts never leak between apps, and the build cost is paid once. */
const INSTANCES = new WeakMap<KitCatalogs, I18n>()

function instanceFor(catalogs: KitCatalogs): I18n {
  const known = INSTANCES.get(catalogs)
  if (known !== undefined) return known
  const instance = i18next.createInstance()
  void instance.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: Object.fromEntries(Object.entries(catalogs).map(([language, catalog]) => [language, { translation: catalog }])),
    // Keys are flat and dotted (`calendar.title`), never a path into a tree.
    keySeparator: false,
    nsSeparator: false,
    initAsync: false,
    showSupportNotice: false,
    interpolation: { escapeValue: false },
  })
  INSTANCES.set(catalogs, instance)
  return instance
}

/** The text lookup of `catalogs` in `language` (a bare or regional tag, `it` / `it-IT`). */
export function kitCatalogText(catalogs: KitCatalogs, language: string): KitCatalogText {
  const t = instanceFor(catalogs).getFixedT(language.length > 0 ? language : 'en')
  // `vars` fill slots only: the lookup's own options come last so a var cannot override them.
  return (key, vars) => t(key, { ...vars, lng: undefined, ns: undefined, defaultValue: undefined })
}

/** The app's own text lookup, in the language the viewer speaks; it changes with the language. */
export function useKitCatalog(catalogs: KitCatalogs): KitCatalogText {
  const { i18n } = useTranslation()
  const language = i18n.language ?? 'en'
  return useMemo(() => kitCatalogText(catalogs, language), [catalogs, language])
}
