/**
 * @vitest-environment jsdom
 *
 * The value and the controls a person chose for a row outlive an app that does not know them (planning#1543), with the
 * real sync engine and the real stores. An older app writes the whole camera preferences back without them.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, describe, expect, it } from 'vitest'

import { setAccessoryControlsEntry, setAccessoryNameEntry, setAccessoryValueEntry } from '../../accessories/accessory-prefs.js'
import { cameraAccessoryPrefs, useCameraPrefsStore } from '../../store/camera-prefs-store.js'
import { useServerScopeStore } from '../../store/server-scope.js'
import { buildAccountSections } from '../account-sections.js'
import type { AccountDocument, AccountNamespace } from '../account-settings-port.js'
import { createAccountSettingsSync, type AccountSync } from '../account-settings-sync.js'
import { forgetAccountCopies } from '../forget-account-copies.js'
import { createMemoryAccountPort, type MemoryAccountPort } from '../memory-account-port.js'

const HUB = 'hub-a'
const CAMERA = 101
const LAMP = 7
const PLUG = 8
const CHOSEN = { choice: { primaryValue: 'measurement:power' } }

const edit = useCameraPrefsStore.getState().updateCameraAccessories
const held = () => cameraAccessoryPrefs(useCameraPrefsStore.getState().prefs, CAMERA).byId
const sections = () => buildAccountSections().filter((s) => s.namespace === 'viewer.cameras' || s.namespace === 'viewer.rows')

async function signIn(port: MemoryAccountPort): Promise<AccountSync> {
  const sync = createAccountSettingsSync({ port, sections: sections(), storage: AsyncStorage })
  await sync.start(HUB)
  await sync.flush()
  return sync
}

/** The document as an older app reads it: without the fields it does not know, at any depth. */
const KNOWN_TO_NEW_ONLY = new Set(['choice', 'noControls'])
const asOlderReads = (value: unknown): AccountDocument =>
  JSON.parse(JSON.stringify(value, (key, inner: unknown) => (KNOWN_TO_NEW_ONLY.has(key) ? undefined : inner)))

/** An older app adopts the camera preferences, something changes there, and it writes the whole record back. */
async function olderAppWrites(port: MemoryAccountPort): Promise<void> {
  const olderNamespaces: readonly AccountNamespace[] = ['viewer.cameras']
  for (const row of await port.get(olderNamespaces)) {
    const document = asOlderReads(row.value)
    const answer = await port.put(row.namespace, { ...document, marker: 'older app' }, row.revision)
    expect(answer.kind).toBe('stored')
  }
}

beforeEach(async () => {
  await AsyncStorage.clear()
  useServerScopeStore.getState().bind(HUB)
  await useCameraPrefsStore.getState().hydrate()
  await forgetAccountCopies(HUB, 'everything')
})

describe('an older app on the same account', () => {
  it('takes no choice away, here or on another device of the account', async () => {
    const port = createMemoryAccountPort()
    edit(CAMERA, (p) => setAccessoryNameEntry(p, LAMP, 'Porch'))
    edit(CAMERA, (p) => setAccessoryValueEntry(p, LAMP, 'measurement:power'))
    edit(CAMERA, (p) => setAccessoryControlsEntry(p, PLUG, { kind: 'none' }))
    const sync = await signIn(port)
    await olderAppWrites(port)
    await sync.poll()
    await sync.flush()
    expect(held()).toEqual({ [LAMP]: { name: 'Porch', ...CHOSEN }, [PLUG]: { noControls: true } })
    sync.stop()

    await forgetAccountCopies(HUB, 'synced')
    expect(held()).toEqual({})
    ;(await signIn(port)).stop()
    expect(held()).toEqual({ [LAMP]: { name: 'Porch', ...CHOSEN }, [PLUG]: { noControls: true } })
  })
})

describe('the two records of one document', () => {
  it('the choices are in theirs alone', async () => {
    const port = createMemoryAccountPort()
    edit(CAMERA, (p) => setAccessoryNameEntry(p, LAMP, 'Porch'))
    edit(CAMERA, (p) => setAccessoryValueEntry(p, LAMP, 'measurement:power'))
    ;(await signIn(port)).stop()
    expect(JSON.stringify(port.row('viewer.cameras')?.value)).toContain('Porch')
    expect(JSON.stringify(port.row('viewer.cameras')?.value)).not.toContain('measurement:power')
    expect(port.row('viewer.rows')?.value).toEqual({ choices: { [CAMERA]: { [LAMP]: CHOSEN } } })
  })

  it('Automatic picked on one device takes the choice from the others', async () => {
    const port = createMemoryAccountPort()
    edit(CAMERA, (p) => setAccessoryValueEntry(p, LAMP, 'measurement:power'))
    const sync = await signIn(port)
    const row = port.row('viewer.rows')
    await port.put('viewer.rows', { choices: {} }, row?.revision ?? null)
    await sync.poll()
    expect(held()).toEqual({})
    sync.stop()
  })

  it('a hub that never held the choices leaves them here when its person signs out', async () => {
    const port = createMemoryAccountPort()
    const camerasOnly = createAccountSettingsSync({ port, sections: sections().filter((s) => s.namespace === 'viewer.cameras'), storage: AsyncStorage })
    edit(CAMERA, (p) => setAccessoryNameEntry(p, LAMP, 'Porch'))
    edit(CAMERA, (p) => setAccessoryValueEntry(p, LAMP, 'measurement:power'))
    await camerasOnly.start(HUB)
    await camerasOnly.flush()
    camerasOnly.stop()
    await forgetAccountCopies(HUB, 'synced')
    expect(held()).toEqual({ [LAMP]: CHOSEN })
    await forgetAccountCopies(HUB, 'everything')
    expect(held()).toEqual({})
  })

  it('what the account sends is read as untrusted', () => {
    const { applyAccountRowChoices } = useCameraPrefsStore.getState()
    for (const raw of [null, 'x', [], { a: 1 }, { [CAMERA]: 'x' }, { [CAMERA]: { [LAMP]: { choice: 4, noControls: 'yes' } } }]) {
      applyAccountRowChoices(raw)
      expect(held(), JSON.stringify(raw)).toEqual({})
    }
  })
})
