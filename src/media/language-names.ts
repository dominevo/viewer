/**
 * The languages the app can name without `Intl.DisplayNames` (the phone's JS engine has none): the names in Italian
 * and English, the app's own languages, and the ISO 639-2 codes a file may carry (terminologic, then bibliographic).
 */
interface Language {
  readonly en: string
  readonly it: string
  readonly three: readonly string[]
}

const LANGUAGES: ReadonlyMap<string, Language> = new Map<string, Language>([
  ['ar', { en: 'Arabic', it: 'Arabo', three: ['ara'] }],
  ['cs', { en: 'Czech', it: 'Ceco', three: ['ces', 'cze'] }],
  ['da', { en: 'Danish', it: 'Danese', three: ['dan'] }],
  ['de', { en: 'German', it: 'Tedesco', three: ['deu', 'ger'] }],
  ['el', { en: 'Greek', it: 'Greco', three: ['ell', 'gre'] }],
  ['en', { en: 'English', it: 'Inglese', three: ['eng'] }],
  ['es', { en: 'Spanish', it: 'Spagnolo', three: ['spa'] }],
  ['fi', { en: 'Finnish', it: 'Finlandese', three: ['fin'] }],
  ['fr', { en: 'French', it: 'Francese', three: ['fra', 'fre'] }],
  ['he', { en: 'Hebrew', it: 'Ebraico', three: ['heb'] }],
  ['hi', { en: 'Hindi', it: 'Hindi', three: ['hin'] }],
  ['hu', { en: 'Hungarian', it: 'Ungherese', three: ['hun'] }],
  ['id', { en: 'Indonesian', it: 'Indonesiano', three: ['ind'] }],
  ['it', { en: 'Italian', it: 'Italiano', three: ['ita'] }],
  ['ja', { en: 'Japanese', it: 'Giapponese', three: ['jpn'] }],
  ['ko', { en: 'Korean', it: 'Coreano', three: ['kor'] }],
  ['nb', { en: 'Norwegian Bokmål', it: 'Norvegese bokmål', three: ['nob'] }], // i18n-ok: the table holds both languages
  ['nl', { en: 'Dutch', it: 'Olandese', three: ['nld', 'dut'] }],
  ['nn', { en: 'Norwegian Nynorsk', it: 'Norvegese nynorsk', three: ['nno'] }], // i18n-ok: the table holds both languages
  ['no', { en: 'Norwegian', it: 'Norvegese', three: ['nor'] }],
  ['pl', { en: 'Polish', it: 'Polacco', three: ['pol'] }],
  ['pt', { en: 'Portuguese', it: 'Portoghese', three: ['por'] }],
  ['ro', { en: 'Romanian', it: 'Rumeno', three: ['ron', 'rum'] }],
  ['ru', { en: 'Russian', it: 'Russo', three: ['rus'] }],
  ['sv', { en: 'Swedish', it: 'Svedese', three: ['swe'] }],
  ['th', { en: 'Thai', it: 'Thailandese', three: ['tha'] }],
  ['tr', { en: 'Turkish', it: 'Turco', three: ['tur'] }],
  ['uk', { en: 'Ukrainian', it: 'Ucraino', three: ['ukr'] }],
  ['vi', { en: 'Vietnamese', it: 'Vietnamita', three: ['vie'] }],
  ['zh', { en: 'Chinese', it: 'Cinese', three: ['zho', 'chi'] }],
])

export const TABLE_LANGUAGES: readonly string[] = [...LANGUAGES.keys()]

const TWO_BY_THREE: ReadonlyMap<string, string> = new Map([...LANGUAGES].flatMap(([two, { three }]) => three.map((code): [string, string] => [code, two])))

/** The two-letter code of a three-letter one; `null` when the table does not have it. */
export function twoLetterCode(three: string): string | null {
  return TWO_BY_THREE.get(three) ?? null
}

/** `code` (two letters) named for `locale`; `null` when the table does not have it. */
export function tableLanguageName(code: string, locale: string): string | null {
  const names = LANGUAGES.get(code)
  if (names === undefined) return null
  return locale.toLowerCase().startsWith('it') ? names.it : names.en
}
