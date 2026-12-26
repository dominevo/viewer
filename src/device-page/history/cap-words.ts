/** The hub's words for a status field, its values and a command, in the app's language. */
import { vocabTextFor, type Locale } from '@dominevo/types/client'

import '../../lib/framework-catalogs.js'
import { withUnit } from '../adjust-model.js'
import { CAP_WORDS } from './cap-words.generated.js'

interface CapWord {
  readonly key: string
  readonly en: string
}

export interface CapWords {
  readonly fields: Readonly<Record<string, { readonly label: CapWord; readonly unit?: string; readonly values?: Readonly<Record<string, CapWord>> }>>
  readonly commands: readonly { readonly method: string; readonly label: CapWord; readonly args?: Readonly<Record<string, unknown>> }[]
}

export type PastValue = string | number | boolean | null | Readonly<Record<string, unknown>>

export interface OnOffWords {
  readonly on: string
  readonly off: string
}

const VALUE_CHARS = 80

const langOf = (language: string): Locale => (language.toLowerCase().startsWith('it') ? 'it' : 'en')
const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  record !== undefined && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined

/** The field's name, or the hub's own spelling when it has none. */
export function fieldName(cap: string, field: string, language: string): string {
  const known = own(own(CAP_WORDS, cap)?.fields, field)
  return known === undefined ? field : vocabTextFor(langOf(language)).text(known.label)
}

/** A command by the words of its button; the arguments tell "turn on" from "turn off". `null` = it has none. */
export function commandName(cap: string, method: string, args: Readonly<Record<string, unknown>>, language: string): string | null {
  const said = (own(CAP_WORDS, cap)?.commands ?? []).filter(
    (c) => c.method === method && Object.entries(c.args ?? {}).every(([key, value]) => JSON.stringify(args[key]) === JSON.stringify(value)),
  )
  const most = Math.max(0, ...said.map((c) => Object.keys(c.args ?? {}).length))
  const best = said.filter((c) => Object.keys(c.args ?? {}).length === most)
  const [only] = best
  return best.length === 1 && only !== undefined ? vocabTextFor(langOf(language)).text(only.label) : null
}

/** A recorded value as a person reads it; `null` was not recorded, and is a dash. */
export function valueName(cap: string, field: string, value: PastValue, language: string, words: OnOffWords): string {
  if (value === null) return '—'
  if (typeof value === 'boolean') return value ? words.on : words.off
  const known = own(own(CAP_WORDS, cap)?.fields, field)
  if (typeof value === 'number') return withUnit(new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value), known?.unit ?? null)
  if (typeof value === 'string') {
    const word = own(known?.values, value)
    return word === undefined ? value : vocabTextFor(langOf(language)).text(word)
  }
  const text = JSON.stringify(value)
  return text.length > VALUE_CHARS ? `${text.slice(0, VALUE_CHARS)}…` : text
}
