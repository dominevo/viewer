/**
 * kit-ai-language — does an engine serve the languages a request names (planning#1520).
 *
 * Tags match on the primary subtag: an engine that declares `de` serves `de-DE`, and one that declares `de-AT` serves
 * `de`. One language is split by script: the two written forms of Chinese are different languages to a reader, so
 * `zh-Hans` and `zh-Hant` never match each other. A tag with no script takes the script of its region.
 */
import type { AiEngineLanguage, AiEngineLanguageState } from './kit-ai-engine.js'

interface ScriptSplit {
  /** The script of a tag that names neither a script nor a listed region. */
  readonly fallback: string
  readonly regions: Readonly<Record<string, string>>
}

/** Languages whose scripts are kept apart. */
const SCRIPT_SPLITS: Readonly<Record<string, ScriptSplit>> = {
  zh: { fallback: 'hans', regions: { tw: 'hant', hk: 'hant', mo: 'hant' } },
}

export interface AiLanguageKey {
  readonly primary: string
  /** Set only for a language that is split by script. */
  readonly script: string | null
}

/** `null`: not a language tag. */
export function aiLanguageKey(tag: string): AiLanguageKey | null {
  const parts = tag.trim().replace(/_/g, '-').toLowerCase().split('-')
  const primary = parts[0] ?? ''
  if (!/^[a-z]{2,3}$/.test(primary)) return null
  const split = SCRIPT_SPLITS[primary]
  if (split === undefined) return { primary, script: null }
  const rest = parts.slice(1)
  const script = rest.find((part) => /^[a-z]{4}$/.test(part))
  if (script !== undefined) return { primary, script }
  const region = rest.find((part) => /^[a-z]{2}$/.test(part))
  return { primary, script: (region === undefined ? undefined : split.regions[region]) ?? split.fallback }
}

export function aiLanguageMatches(wanted: string, offered: string): boolean {
  const a = aiLanguageKey(wanted)
  const b = aiLanguageKey(offered)
  return a !== null && b !== null && a.primary === b.primary && a.script === b.script
}

export type AiLanguageVerdict = AiEngineLanguageState | 'not-supported'

/** The nearest to usable first. */
const BEST_FIRST: readonly AiEngineLanguageState[] = ['ready', 'preparing', 'missing']
/** The furthest from usable first. */
const WORST_FIRST: readonly AiLanguageVerdict[] = ['not-supported', 'missing', 'preparing', 'ready']

function oneLanguage(wanted: string, offered: readonly AiEngineLanguage[]): AiLanguageVerdict {
  const states = offered.filter((language) => aiLanguageMatches(wanted, language.tag)).map((language) => language.state)
  return BEST_FIRST.find((state) => states.includes(state)) ?? 'not-supported'
}

/** Every wanted language against what the engine declares: the verdict of the worst one. */
export function aiLanguagesVerdict(wanted: readonly string[], offered: readonly AiEngineLanguage[]): AiLanguageVerdict {
  const verdicts = wanted.map((tag) => oneLanguage(tag, offered))
  return WORST_FIRST.find((verdict) => verdicts.includes(verdict)) ?? 'ready'
}
