import { describe, expect, it } from 'vitest'
import { NOTIFICATIONS_ROW_SUBTITLE_KEYS, hubRegistrationView, notificationsRowState } from '../notifications-row.js'
import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'

describe('notificationsRowState', () => {
  it('is on only when the permission is granted, the flag is set AND the hub on screen holds the registration', () => {
    expect(notificationsRowState('granted', true, 'registered')).toBe('on')
    expect(notificationsRowState('granted', true, 'failed')).toBe('on')
    expect(notificationsRowState('granted', false, 'registered')).toBe('off')
    expect(notificationsRowState('undetermined', false, 'none')).toBe('off')
    expect(notificationsRowState('undetermined', true, 'registered')).toBe('off')
  })

  it('reads not-registered, not on, for a hub that does not know the phone', () => {
    expect(notificationsRowState('granted', true, 'none')).toBe('unregistered')
  })

  it('reads denied whatever the flag or the hub says', () => {
    expect(notificationsRowState('denied', false, 'none')).toBe('denied')
    expect(notificationsRowState('denied', true, 'registered')).toBe('denied')
  })
})

describe('hubRegistrationView', () => {
  const registered = { hubKey: 'hub-a', state: { kind: 'registered', deviceId: '1' } } as const
  it('answers for the hub the state was reached on, and only that one', () => {
    expect(hubRegistrationView(registered, 'hub-a')).toBe('registered')
    expect(hubRegistrationView(registered, 'hub-b')).toBe('none')
    expect(hubRegistrationView(registered, null)).toBe('none')
  })

  it('tells a failed attempt from none', () => {
    expect(hubRegistrationView({ hubKey: 'hub-a', state: { kind: 'failed', reason: 'unreachable' } }, 'hub-a')).toBe('failed')
    expect(hubRegistrationView({ hubKey: 'hub-a', state: { kind: 'not-registered' } }, 'hub-a')).toBe('none')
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
