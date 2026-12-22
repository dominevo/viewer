/** kit-text — the one text lookup behind the kit's `useT` (host API 24: `vars` fill slots and pick the plural form). */

/** Values for the `{{name}}` slots of a text; a `count` also picks the plural form the catalog has for the key. */
export type KitTextVars = Readonly<Record<string, string | number>>

/** The lookup i18next's `t` offers, narrowed to what the kit passes. */
export type KitTranslate = (key: string, options: { readonly defaultValue: string } & KitTextVars) => string

/** The catalog's text for `key`, else `fallback`; `vars` fill the slots of either. A var named `defaultValue` cannot override the fallback. */
export function kitText(translate: KitTranslate, key: string, fallback: string, vars?: KitTextVars): string {
  return translate(key, { ...vars, defaultValue: fallback })
}
