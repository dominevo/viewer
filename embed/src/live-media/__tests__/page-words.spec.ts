/** The words of a page without a host are the app's own, said once more: this is what keeps the two the same. */
import { describe, expect, it } from 'vitest'
import en from '../../../../locales/en.json'
import it_ from '../../../../locales/it.json'
import { PAGE_TEXTS, pageWords } from '../page-words'

function sentence(catalog: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => Reflect.get(Object(node), part), catalog)
}

/** Everything a tile that shows one live camera can say. */
const SAYS = [
  'not-found', 'scope', 'revoked', 'battery-asleep', 'battery-unavailable', 'codec-unsupported', 'no-media-source',
  'insecure-address', 'old-hub', 'invalid', 'expired', 'bad-request', 'no-source', 'busy', 'ticket-late',
  'no-connection', 'switched-off', 'connection-lost', 'ticket-refused', 'no-picture', 'refused', 'frozen',
  'buffer-error', 'view-over', 'link-slow', 'detection-busy', 'sound-not-offered', 'sound-unplayable', 'sound-failed',
  'talk-busy', 'talk-asleep', 'talk-microphone', 'talk-failed', 'talk-no-microphone', 'talk-not-offered',
  'talk-camera', 'talk-live', 'talk-ended',
]

describe('pageWords', () => {
  it.each([['en', en], ['it', it_]] as const)('says what the app says, in %s', (language, catalog) => {
    for (const [key, text] of Object.entries(PAGE_TEXTS[language])) expect(text, key).toBe(sentence(catalog, key))
  })

  it.each(['en', 'it'])('has a sentence for all that a tile can say, in %s', (language) => {
    const words = pageWords(language)
    for (const word of SAYS) expect(words[word], word).toMatch(/ /)
    // A word without a sentence is left out: never the key of one.
    for (const text of Object.values(words)) expect(text).not.toMatch(/^(v2|native)\./)
  })

  it('speaks the language of the device, and English where it knows no other', () => {
    expect(pageWords('it')).toEqual(pageWords('it-CH'))
    expect(pageWords('it')).not.toEqual(pageWords('en'))
    for (const other of ['fr-FR', '', undefined, 'italics']) expect(pageWords(other)).toEqual(pageWords('en'))
  })

  it('sends nobody to settings that a notification does not have', () => {
    for (const language of ['en', 'it']) {
      const words = pageWords(language)
      for (const word of ['no-media-source', 'insecure-address', 'old-hub']) expect(words[word]).toMatch(/app/)
    }
  })
})
