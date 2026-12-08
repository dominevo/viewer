import { describe, expect, it } from 'vitest'
import { notificationsSupportedOn } from '../native-support.js'

describe('notificationsSupportedOn', () => {
  it('is true only on iOS with the native module in the binary', () => {
    expect(notificationsSupportedOn('ios', true)).toBe(true)
    expect(notificationsSupportedOn('ios', false)).toBe(false)
  })

  it('is false on web and Android even with the module', () => {
    expect(notificationsSupportedOn('web', true)).toBe(false)
    expect(notificationsSupportedOn('android', true)).toBe(false)
  })
})
