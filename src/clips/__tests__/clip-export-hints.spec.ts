/**
 * Where the "Save clip" dialog sends the operator for the finished file: the
 * Library while its Media section is offered, the Activity list otherwise. A
 * hint naming a section the app does not show is a dead end.
 */
import { describe, expect, it } from 'vitest'
import enLocale from '../../../locales/en.json'
import itLocale from '../../../locales/it.json'
import { clipExportHintKeys } from '../clip-export-hints.js'

const MEDIA_ON = { scenesLibrary: false, mediaLibrary: true } as const
const MEDIA_OFF = { scenesLibrary: false, mediaLibrary: false } as const

function lookup(tree: unknown, key: string): string {
  const value = key.split('.').reduce<unknown>((node, part) => {
    if (node !== null && typeof node === 'object' && part in node) return Reflect.get(node, part)
    return undefined
  }, tree)
  if (typeof value !== 'string') throw new Error(`missing i18n key: ${key}`)
  return value
}

describe('clipExportHintKeys', () => {
  it('Media on: the hints name the Library', () => {
    const keys = clipExportHintKeys(MEDIA_ON)
    expect(lookup(enLocale, keys.pick)).toContain('Library')
    expect(lookup(enLocale, keys.ready)).toContain('Library')
    expect(lookup(itLocale, keys.ready)).toContain('Libreria')
  })

  it('Media off: the hints name Activity and never the Library', () => {
    const keys = clipExportHintKeys(MEDIA_OFF)
    for (const key of [keys.pick, keys.ready]) {
      expect(lookup(enLocale, key)).toContain('Activity')
      expect(lookup(enLocale, key)).not.toContain('Library')
      expect(lookup(itLocale, key)).toContain('Attività')
      expect(lookup(itLocale, key)).not.toContain('Libreria')
    }
  })

  it('the shipped build (Media off) points at Activity', () => {
    expect(clipExportHintKeys()).toEqual(clipExportHintKeys(MEDIA_OFF))
  })
})
