import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, expect, it, vi } from 'vitest'

import { HUB_WORD_STORAGE_KEY, knownHubFeatures, useHubWordStore } from '../hub-word-store.js'
import { useServerScopeStore } from '../server-scope.js'

const keyOf = (hub: string): string => `${HUB_WORD_STORAGE_KEY}@${hub}`
const onHub = (hub: string | null): void => useServerScopeStore.getState().bind(hub)

beforeEach(async () => {
  await AsyncStorage.clear()
  onHub('a')
  useHubWordStore.setState({ serverId: null, features: null })
})

it('knows nothing of a hub that never said anything', async () => {
  await useHubWordStore.getState().hydrate()
  expect(knownHubFeatures()).toEqual({})
})

it('keeps what a hub said for the next launch', async () => {
  useHubWordStore.getState().heard(['auto'])
  expect(knownHubFeatures()).toEqual({ hubFeatures: ['auto'] })
  await vi.waitFor(async () => expect(await AsyncStorage.getItem(keyOf('a'))).toBe('["auto"]'))
  useHubWordStore.setState({ serverId: null, features: null })
  await useHubWordStore.getState().hydrate()
  expect(knownHubFeatures()).toEqual({ hubFeatures: ['auto'] })
})

it('knows that a hub can do nothing of it, which is not the same as not knowing', () => {
  useHubWordStore.getState().heard([])
  expect(knownHubFeatures()).toEqual({ hubFeatures: [] })
})

it('never takes the word of one hub for another', async () => {
  await AsyncStorage.setItem(keyOf('b'), '[]')
  useHubWordStore.getState().heard(['auto'])
  onHub('b')
  expect(knownHubFeatures()).toEqual({})
  await vi.waitFor(() => expect(knownHubFeatures()).toEqual({ hubFeatures: [] }))
})

it('takes what the hub says now over what the disk is still being read for', async () => {
  let answer: (raw: string) => void = () => undefined
  const disk = vi.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(
    () => new Promise((resolve) => {
      answer = resolve
    }),
  )
  const read = useHubWordStore.getState().hydrate()
  await vi.waitFor(() => expect(disk).toHaveBeenCalled())
  useHubWordStore.getState().heard(['auto'])
  answer('[]')
  await read
  expect(knownHubFeatures()).toEqual({ hubFeatures: ['auto'] })
})

it('knows nothing when what was kept cannot be read', async () => {
  await AsyncStorage.setItem(keyOf('a'), '{broken')
  await useHubWordStore.getState().hydrate()
  expect(knownHubFeatures()).toEqual({})
})
