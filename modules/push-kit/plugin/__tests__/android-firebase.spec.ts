import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { androidFirebaseStrings } = require('../android-firebase.js')

const FULL = { projectId: 'p', applicationId: '1:2:android:3', apiKey: 'k', senderId: '2' }

describe('the Firebase values of the Android build', () => {
  it('writes nothing while all four are empty: call pushes are not configured', () => {
    expect(androidFirebaseStrings(undefined)).toEqual([])
    expect(androidFirebaseStrings({ projectId: '', applicationId: '', apiKey: '', senderId: '' })).toEqual([])
  })

  it('writes the four as string resources', () => {
    expect(androidFirebaseStrings(FULL)).toEqual([
      ['dominevo_firebase_project_id', 'p'],
      ['dominevo_firebase_application_id', '1:2:android:3'],
      ['dominevo_firebase_api_key', 'k'],
      ['dominevo_firebase_sender_id', '2'],
    ])
  })

  it('refuses a part of them, naming what is missing and no value', () => {
    expect(() => androidFirebaseStrings({ ...FULL, apiKey: '', senderId: undefined })).toThrow(
      'push-kit: androidFirebase lacks apiKey, senderId',
    )
  })
})
