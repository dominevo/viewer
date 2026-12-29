import { describe, expect, it } from 'vitest'
import { notificationTextFields } from '../notification-text.js'

describe('notificationTextFields', () => {
  it('reads present fields, trimmed', () => {
    expect(
      notificationTextFields({
        notificationTitle: '  Person at door ',
        notificationSubtitle: 'Front',
        notificationBody: 'Alice arrived',
      }),
    ).toEqual({
      notificationTitle: 'Person at door',
      notificationSubtitle: 'Front',
      notificationBody: 'Alice arrived',
    })
  })
  it('omits absent, blank and non-string fields', () => {
    expect(notificationTextFields({})).toEqual({})
    expect(
      notificationTextFields({ notificationTitle: '   ', notificationSubtitle: 4, notificationBody: null }),
    ).toEqual({})
  })
})
