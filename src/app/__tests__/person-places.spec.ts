/**
 * @vitest-environment jsdom
 *
 * Where a person was in each app goes with his session (planning#1685), whether he signed out or somebody else signs in.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, describe, expect, it } from 'vitest'

import { APP_PLACES_STORAGE_KEY, placeMemory } from '../../apps/place-memory.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { forgetPersonData } from '../person-data.js'

const TOKEN = `h.${Buffer.from(JSON.stringify({ userId: 'person-a' })).toString('base64')}.s`
const HUB = { id: 'hub-a', serverUrl: 'http://hub.test:8080' }

describe('the places a person left', () => {
  beforeEach(() => AsyncStorage.clear())

  it.each(['synced', 'everything'] as const)('are gone from this hub, and only from it (%s)', async (extent) => {
    const token = `${TOKEN}${extent}`
    for (const hub of ['hub-a', 'hub-b']) {
      const session = placeMemory.session(hub, token)
      await session?.ready()
      session?.frame('admin').remember('/devices/7')
    }
    await placeMemory.flush()
    expect(await AsyncStorage.getItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-a'))).toContain('/devices/7')
    await forgetPersonData(HUB, extent)
    expect(await AsyncStorage.getItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-a'))).toBeNull()
    expect(await AsyncStorage.getItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-b'))).toContain('/devices/7')
  })
})
