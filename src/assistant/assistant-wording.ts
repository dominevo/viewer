/**
 * assistant-wording — the words the assistant's screens share (planning#1520), pure.
 *
 * A text names the device it is read on: "this phone" on a phone, "this device" on a tablet, the web and the
 * desktop. The noun is one interpolated word, so no text exists in two copies.
 */

export type AssistantDeviceNoun = 'phone' | 'device'

export interface AssistantDeviceFacts {
  /** `Platform.OS`. */
  readonly os: string
  /** A tablet by its hardware class, on either mobile system. */
  readonly isTablet: boolean
}

export function assistantDeviceNoun(facts: AssistantDeviceFacts): AssistantDeviceNoun {
  if (facts.isTablet) return 'device'
  return facts.os === 'ios' || facts.os === 'android' ? 'phone' : 'device'
}

/** i18n key of the noun, lower case, as it follows "this" / "the". */
export const ASSISTANT_DEVICE_NOUN_KEYS: Readonly<Record<AssistantDeviceNoun, string>> = {
  phone: 'v2.assistant.nounPhone',
  device: 'v2.assistant.nounDevice',
}

/**
 * How a language's name starts a sentence. A language where the name takes an article picks it by the name's first
 * sound (three forms); a language without one writes the same text under the three keys.
 */
export type LanguageSubjectForm = 'plain' | 'cluster' | 'elided'

const CLUSTER_START = /^(s[^aeiou]|z|gn|ps|x|y)/i
// A silent h counts as the vowel after it ("l'hindi").
const VOWEL_START = /^h?[aeiouàèéìòù]/i

export function languageSubjectForm(name: string): LanguageSubjectForm {
  if (VOWEL_START.test(name)) return 'elided'
  return CLUSTER_START.test(name) ? 'cluster' : 'plain'
}

export const LANGUAGE_SUBJECT_KEYS: Readonly<Record<LanguageSubjectForm, string>> = {
  plain: 'v2.assistant.languageSubjectPlain',
  cluster: 'v2.assistant.languageSubjectCluster',
  elided: 'v2.assistant.languageSubjectElided',
}

/** A list of names as one line: the first starts with a capital, the rest stay as given ("Italiano, tedesco, inglese"). */
export function languageLine(names: readonly string[]): string {
  const line = names.filter((name) => name.trim() !== '').join(', ')
  return line === '' ? '' : `${line.charAt(0).toLocaleUpperCase()}${line.slice(1)}`
}
