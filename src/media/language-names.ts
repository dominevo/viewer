/**
 * The names of the languages the app offers, for a JS engine with no `Intl.DisplayNames` (the phone's).
 * Keyed by two-letter code; Italian and English, the app's own languages.
 */
type Names = Readonly<Record<'en' | 'it', string>>

const NAMES: ReadonlyMap<string, Names> = new Map([
  ['ar', { en: 'Arabic', it: 'Arabo' }],
  ['de', { en: 'German', it: 'Tedesco' }],
  ['el', { en: 'Greek', it: 'Greco' }],
  ['en', { en: 'English', it: 'Inglese' }],
  ['es', { en: 'Spanish', it: 'Spagnolo' }],
  ['fr', { en: 'French', it: 'Francese' }],
  ['hi', { en: 'Hindi', it: 'Hindi' }],
  ['id', { en: 'Indonesian', it: 'Indonesiano' }],
  ['it', { en: 'Italian', it: 'Italiano' }],
  ['ja', { en: 'Japanese', it: 'Giapponese' }],
  ['ko', { en: 'Korean', it: 'Coreano' }],
  ['nl', { en: 'Dutch', it: 'Olandese' }],
  ['pl', { en: 'Polish', it: 'Polacco' }],
  ['pt', { en: 'Portuguese', it: 'Portoghese' }],
  ['ru', { en: 'Russian', it: 'Russo' }],
  ['sv', { en: 'Swedish', it: 'Svedese' }],
  ['th', { en: 'Thai', it: 'Thailandese' }],
  ['tr', { en: 'Turkish', it: 'Turco' }],
  ['uk', { en: 'Ukrainian', it: 'Ucraino' }],
  ['vi', { en: 'Vietnamese', it: 'Vietnamita' }],
  ['zh', { en: 'Chinese', it: 'Cinese' }],
])

/** `code` (two letters) named for `locale`; `null` when the table does not have it. */
export function tableLanguageName(code: string, locale: string): string | null {
  const names = NAMES.get(code)
  if (names === undefined) return null
  return locale.toLowerCase().startsWith('it') ? names.it : names.en
}
