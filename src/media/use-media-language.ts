import { useLanguageStore } from '../store/language-store.js'
import { resolveLanguage } from '../data/use-language.js'

/** The active UI language (the account preference, else the device locale) as a language code. */
export function useMediaLanguage(): string {
  return resolveLanguage(useLanguageStore((s) => s.preference))
}
