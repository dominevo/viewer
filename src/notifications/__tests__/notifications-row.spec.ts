import { describe, expect, it } from 'vitest'
import { NOTIFICATIONS_ROW_SUBTITLE_KEYS, notificationsRowState } from '../notifications-row.js'
import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'

describe('notificationsRowState', () => {
  it('is on only when the permission is granted AND the flag is set', () => {
    expect(notificationsRowState('granted', true)).toBe('on')
    expect(notificationsRowState('granted', false)).toBe('off')
    expect(notificationsRowState('undetermined', false)).toBe('off')
    expect(notificationsRowState('undetermined', true)).toBe('off')
  })

  it('reads denied whatever the flag says', () => {
    expect(notificationsRowState('denied', false)).toBe('denied')
    expect(notificationsRowState('denied', true)).toBe('denied')
  })
})

describe('row subtitles', () => {
  const resolve = (tree: unknown, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (typeof node === 'object' && node !== null ? Reflect.get(node, part) : undefined), tree)

  it('every state has a subtitle in both locales', () => {
    for (const key of Object.values(NOTIFICATIONS_ROW_SUBTITLE_KEYS)) {
      expect(typeof resolve(en, key)).toBe('string')
      expect(typeof resolve(it_, key)).toBe('string')
    }
  })
})
