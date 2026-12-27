/**
 * @vitest-environment jsdom
 *
 * The update entry of the Activity names what a restart brings, in one entry with one restart (planning#909).
 */
import { cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { readyAppUpdates, type AppBuildStatus } from '../../plugins/app-builds-store.js'
import { ActivityRow } from '../ActivityRow.js'
import { upsertAppUpdate, type ActivityList } from '../activity-model.js'
import { appUpdateDraft, updateVersionOf, type AppUpdateStatus } from '../app-update-activity.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const idle: AppUpdateStatus = { isChecking: false, isDownloading: false, isUpdatePending: false, downloadProgress: undefined, checkError: null, downloadError: null }
const held = (name: string, next: string | null): AppBuildStatus => ({ label: { key: `none.${name}`, fallback: name }, running: '0.0.1', runningVersion: '0.0.1', next, nextVersion: next, phase: 'idle' })
const apps = (...names: readonly string[]) => readyAppUpdates(Object.fromEntries(names.map((n) => [n, held(n, '0.2.4+abcdef')])))
const manifest = { extra: { expoClient: { version: '1.0.9' } } }

function show(status: AppUpdateStatus, ready: ReturnType<typeof apps>): () => void {
  const list: ActivityList = upsertAppUpdate([], appUpdateDraft(status, false, ready), 5)
  expect(list).toHaveLength(1)
  const onRestart = vi.fn(async () => undefined)
  const none = async (): Promise<void> => undefined
  mountScreen(React.createElement(ActivityRow, { item: list[0]!, nowMs: 5, onDownload: none, onShare: none, onRemove: vi.fn(), onRestart, onOpenResult: none }), { hub: {} })
  return onRestart
}
afterEach(cleanup)

describe('the entry', () => {
  it('names the one app that is ready, with its version, and restarts', () => {
    const onRestart = show(idle, apps('Calendar'))
    expect(screen.getByText('Calendar 0.2.4 is ready')).toBeTruthy()
    fireEvent.click(screen.getByText('Restart now'))
    expect(onRestart).toHaveBeenCalledTimes(1)
  })
  it('says that a build is a beta', () => {
    show(idle, readyAppUpdates({ a: { ...held('Calendar', '0.3.0+abcdef'), nextBeta: true } }))
    expect(screen.getByText('Calendar 0.3.0 (beta) is ready')).toBeTruthy()
  })
  it('says the app itself for its own update, with its version when the update says it', () => {
    show({ ...idle, isUpdatePending: true, downloadedManifest: manifest }, [])
    expect(screen.getByText('Dominevo app 1.0.9 is ready')).toBeTruthy()
    cleanup()
    show({ ...idle, isUpdatePending: true }, [])
    expect(screen.getByText('Dominevo app is ready')).toBeTruthy()
  })
  it('is one entry with one restart for several', () => {
    show({ ...idle, isUpdatePending: true, downloadedManifest: manifest }, apps('Media', 'Calendar'))
    expect(screen.getByText('3 updates are ready')).toBeTruthy()
    expect(screen.getByText('Dominevo app 1.0.9, Calendar 0.2.4, Media 0.2.4')).toBeTruthy()
    expect(screen.getAllByText('Restart now')).toHaveLength(1)
  })
})

describe('what it is made of', () => {
  it('an app without a newer copy is not in it', () => {
    expect(readyAppUpdates({ a: held('A', null) })).toEqual([])
    expect(appUpdateDraft(idle, false, [])).toBeNull()
  })
  it('a ready app is told even when the update of the app itself failed', () => {
    expect(appUpdateDraft({ ...idle, downloadError: { message: 'x' } }, false, apps('Media'))).toMatchObject({ state: 'ready', updates: [{ version: '0.2.4' }] })
  })
  it('reads no version from a manifest that has none', () => {
    for (const none of [undefined, null, {}, { extra: null }, { extra: { expoClient: { version: 3 } } }]) expect(updateVersionOf(none)).toBeNull()
  })
  it('one more app ready is news again after "later"; the same ones are not', () => {
    const first = upsertAppUpdate([], appUpdateDraft(idle, false, apps('Media')), 5).map((i) => (i.kind === 'app-update' ? { ...i, dismissed: true, seen: true } : i))
    expect(upsertAppUpdate(first, appUpdateDraft(idle, false, apps('Media')), 6)).toBe(first)
    expect(upsertAppUpdate(first, appUpdateDraft(idle, false, apps('Media', 'Calendar')), 7)[0]).toMatchObject({ dismissed: false, seen: false })
  })
})
