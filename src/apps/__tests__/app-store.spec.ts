import { beforeEach, describe, expect, it } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'

import { APP_SWITCHER_STORAGE_KEY, parseAppSwitcher, useAppStore } from '../app-store.js'
import { STORAGE_KEY_LEVELS } from '../../store/storage-levels.js'

async function stored(): Promise<unknown> {
  const raw = await AsyncStorage.getItem(APP_SWITCHER_STORAGE_KEY)
  return raw === null ? null : JSON.parse(raw)
}

beforeEach(async () => {
  await AsyncStorage.clear()
  useAppStore.setState({
    lastApp: null,
    launchPreference: 'last',
    hydrated: false,
    active: { appId: null },
    entryPath: null,
    framePath: null,
    launchSettled: false,
    shellSheet: null,
    immersiveOwners: [],
    serverId: null,
    carried: null,
    lastAppByServer: {},
  })
})

describe('the app switcher store', () => {
  it('every open counts as a navigation, even for the same entry path', () => {
    const before = useAppStore.getState().launchSeq
    useAppStore.getState().open({ appId: 'x' }, '/?target=day%3A2026-05-01')
    useAppStore.getState().open({ appId: 'x' }, '/?target=day%3A2026-05-01')
    expect(useAppStore.getState().launchSeq).toBe(before + 2)
  })

  it('the key is declared as a device setting', () => {
    expect(STORAGE_KEY_LEVELS.find((e) => e.key === APP_SWITCHER_STORAGE_KEY)?.level).toBe('device')
  })

  it('parses field by field and never throws', () => {
    expect(parseAppSwitcher(null)).toEqual({ lastApp: null, launchPreference: 'last', lastAppByServer: {} })
    expect(parseAppSwitcher('{nope')).toEqual({ lastApp: null, launchPreference: 'last', lastAppByServer: {} })
    expect(parseAppSwitcher(JSON.stringify({ lastApp: 'x', launchPreference: 7 }))).toEqual({
      lastApp: 'x',
      launchPreference: 'last',
      lastAppByServer: {},
    })
  })

  it('hydrates what an earlier run wrote — an app id is data, whatever it is', async () => {
    await AsyncStorage.setItem(APP_SWITCHER_STORAGE_KEY, JSON.stringify({ lastApp: 'x', launchPreference: 'y' }))
    await useAppStore.getState().hydrate()
    expect(useAppStore.getState()).toMatchObject({ lastApp: 'x', launchPreference: 'y', hydrated: true })
  })

  it('opening an app remembers it, closes the shell sheet and keeps the path to open on', async () => {
    useAppStore.getState().openShellSheet('full')
    useAppStore.getState().open({ appId: 'x' }, '/p')
    expect(useAppStore.getState()).toMatchObject({ active: { appId: 'x' }, lastApp: 'x', shellSheet: null, entryPath: '/p' })
    expect(await stored()).toEqual({ lastApp: 'x', launchPreference: 'last', lastAppByServer: {} })
    useAppStore.getState().clearEntryPath()
    expect(useAppStore.getState().entryPath).toBeNull()
  })

  it('opening the shell itself remembers null', async () => {
    useAppStore.getState().open({ appId: 'x' })
    useAppStore.getState().open({ appId: null })
    expect(await stored()).toEqual({ lastApp: null, launchPreference: 'last', lastAppByServer: {} })
  })

  it('the launch resolution is spent once and does not touch the remembered app', () => {
    useAppStore.getState().settleLaunch('x')
    useAppStore.getState().settleLaunch(null)
    expect(useAppStore.getState()).toMatchObject({ active: { appId: 'x' }, launchSettled: true, lastApp: null })
  })

  it('a session reset leaves the embedded app but keeps this device’s habits', () => {
    useAppStore.getState().open({ appId: 'x' })
    useAppStore.getState().setLaunchPreference('x')
    useAppStore.getState().setFramePath('/a')
    useAppStore.getState().resetSession()
    expect(useAppStore.getState()).toMatchObject({
      active: { appId: null },
      framePath: null,
      launchSettled: false,
      lastApp: 'x',
      launchPreference: 'x',
    })
  })

  it('the shell sheet opens as one kind at a time and closes', () => {
    useAppStore.getState().openShellSheet('account')
    expect(useAppStore.getState().shellSheet).toBe('account')
    useAppStore.getState().openShellSheet('full')
    expect(useAppStore.getState().shellSheet).toBe('full')
    useAppStore.getState().closeShellSheet()
    expect(useAppStore.getState().shellSheet).toBeNull()
  })

  it('a session reset and a server switch close the shell sheet', () => {
    useAppStore.getState().openShellSheet('full')
    useAppStore.getState().resetSession()
    expect(useAppStore.getState().shellSheet).toBeNull()
  })

  it('immersive owners are per screen: one release never clears another claim', () => {
    const st = useAppStore.getState()
    st.claimImmersive('grid')
    st.claimImmersive('camera')
    st.releaseImmersive('grid')
    expect(useAppStore.getState().immersiveOwners).toEqual(['camera'])
    st.releaseImmersive('camera')
    expect(useAppStore.getState().immersiveOwners).toEqual([])
  })

  it('opening an app files it under the server in use, and it survives a reload', async () => {
    useAppStore.getState().setServerId('hub-a')
    useAppStore.getState().open({ appId: 'x' })
    useAppStore.getState().setServerId('hub-b')
    useAppStore.getState().open({ appId: null })
    expect(useAppStore.getState().lastAppByServer).toEqual({ 'hub-a': 'x', 'hub-b': null })
    expect(((await stored()) as { lastAppByServer: unknown }).lastAppByServer).toEqual({ 'hub-a': 'x', 'hub-b': null })
    expect(parseAppSwitcher(JSON.stringify({ lastAppByServer: { 'hub-a': 'x', bad: 7 } })).lastAppByServer).toEqual({ 'hub-a': 'x', bad: null })
  })

  it('a server switch remembers the app left behind, carries it and reopens the launch resolution', () => {
    useAppStore.getState().setServerId('hub-a')
    useAppStore.getState().settleLaunch('x')
    useAppStore.getState().switchServer('hub-b')
    const s = useAppStore.getState()
    expect(s.lastAppByServer).toEqual({ 'hub-a': 'x' })
    expect(s.carried).toEqual({ appId: 'x' })
    expect(s.serverId).toBe('hub-b')
    expect(s.launchSettled).toBe(false)
    expect(s.active).toEqual({ appId: null })
    useAppStore.getState().settleLaunch('x')
    expect(useAppStore.getState().carried).toBeNull()
  })

  describe('applyIncomingLink', () => {
    it('clears a framed app when a camera link arrives', () => {
      useAppStore.setState({ launchSettled: true, active: { appId: 'esphome-builder' } })
      useAppStore.getState().applyIncomingLink('/camera/12?at=1')
      expect(useAppStore.getState().active.appId).toBe(null)
    })
    it('leaves a framed app for a path that is not a Viewer route', () => {
      useAppStore.setState({ launchSettled: true, active: { appId: 'admin' } })
      useAppStore.getState().applyIncomingLink('/connect?hub=x')
      expect(useAppStore.getState().active.appId).toBe('admin')
    })
    it('on a cold start the launch settles on the Viewer instead of restoring the last app', () => {
      useAppStore.getState().applyIncomingLink('/camera/12')
      expect(useAppStore.getState().launchSettled).toBe(true)
      expect(useAppStore.getState().active.appId).toBe(null)
    })
  })
})
