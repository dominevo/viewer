/**
 * update-state — the viewer-bundle row of Settings → About (planning#1229): what expo-updates' flags
 * mean for the row, which actions it offers, and that a failure names its reason.
 */
import { describe, expect, it, vi } from 'vitest'

import { actionDisabled, bundleActions, bundleAvailable, shellState } from '../version-list-model.js'
import { bundleState, checkNow, redownload, type UpdatesCalls, type UpdatesFlags } from '../update-state.js'

const IDLE: UpdatesFlags = {
  isEnabled: true,
  isChecking: false,
  isDownloading: false,
  isUpdatePending: false,
  isUpdateAvailable: false,
  downloadProgress: undefined,
  checkError: undefined,
  downloadError: undefined,
}

describe('bundleState', () => {
  it('maps every flag to a state', () => {
    expect(bundleState(IDLE)).toEqual({ kind: 'upToDate' })
    expect(bundleState({ ...IDLE, isChecking: true })).toEqual({ kind: 'checking' })
    expect(bundleState({ ...IDLE, isUpdateAvailable: true })).toEqual({ kind: 'available' })
    expect(bundleState({ ...IDLE, isDownloading: true, downloadProgress: 0.64 })).toEqual({ kind: 'downloading', progress: 0.64 })
    expect(bundleState({ ...IDLE, isDownloading: true })).toEqual({ kind: 'downloading', progress: null })
    expect(bundleState({ ...IDLE, isUpdatePending: true })).toEqual({ kind: 'restart' })
  })

  it('updates being off is its own state, never "up to date"', () => {
    expect(bundleState({ ...IDLE, isEnabled: false })).toEqual({ kind: 'disabled' })
  })

  it('a failure names its reason and outranks a download or a check in flight', () => {
    expect(bundleState({ ...IDLE, downloadError: { message: 'A file is missing on the hub' }, isDownloading: true })).toEqual({ kind: 'failed', reason: 'A file is missing on the hub' })
    expect(bundleState({ ...IDLE, checkError: { message: 'offline' }, isChecking: true })).toEqual({ kind: 'failed', reason: 'offline' })
  })

  it('an error with no message is still a failure; a null error (iOS bridge) is none', () => {
    expect(bundleState({ ...IDLE, checkError: {} })).toEqual({ kind: 'failed', reason: null })
    expect(bundleState({ ...IDLE, checkError: null, downloadError: null })).toEqual({ kind: 'upToDate' })
  })
})

describe('the rows around it', () => {
  it('the actions: none when updates are off, restart first when a bundle is ready', () => {
    expect(bundleActions({ kind: 'disabled' })).toEqual([])
    expect(bundleActions({ kind: 'upToDate' })).toEqual(['check', 'redownload'])
    expect(bundleActions({ kind: 'restart' })).toEqual(['restart', 'check', 'redownload'])
  })

  it('the available version is the installed one only when current, else unknown', () => {
    expect(bundleAvailable('0.1.92', { kind: 'upToDate' })).toBe('0.1.92')
    expect(bundleAvailable('0.1.92', { kind: 'available' })).toBe('—')
  })

  it('a check or download in flight leaves only restart pressable; a busy row nothing', () => {
    expect(actionDisabled('check', { kind: 'checking' }, false)).toBe(true)
    expect(actionDisabled('restart', { kind: 'downloading', progress: null }, false)).toBe(false)
    expect(actionDisabled('check', { kind: 'upToDate' }, true)).toBe(true)
    expect(actionDisabled('check', { kind: 'upToDate' }, false)).toBe(false)
  })

  it('the shell row: a newer store build, current, or not known', () => {
    expect(shellState('newer-available')).toEqual({ kind: 'storeNewer' })
    expect(shellState('up-to-date')).toEqual({ kind: 'upToDate' })
    expect(shellState('unknown')).toEqual({ kind: 'unknown' })
  })
})

describe('the actions', () => {
  const calls = (over: Partial<UpdatesCalls> = {}): UpdatesCalls => ({
    checkForUpdateAsync: vi.fn(async () => ({ isAvailable: true })),
    fetchUpdateAsync: vi.fn(async () => ({ isNew: true })),
    reload: vi.fn(async () => undefined),
    ...over,
  })

  it('check now asks the server and reports whether a bundle is there, fetching nothing', async () => {
    const c = calls()
    expect(await checkNow(c)).toEqual({ kind: 'done', available: true })
    expect(c.fetchUpdateAsync).not.toHaveBeenCalled()
  })

  it('check now that fails says why', async () => {
    expect(await checkNow(calls({ checkForUpdateAsync: async () => { throw new Error('Network request failed') } }))).toEqual({ kind: 'failed', reason: 'Network request failed' })
  })

  it('re-download fetches, then restarts — in that order', async () => {
    const order: string[] = []
    const c = calls({
      fetchUpdateAsync: async () => { order.push('fetch'); return {} },
      reload: async () => { order.push('reload') },
    })
    expect(await redownload(c)).toEqual({ kind: 'done', available: false })
    expect(order).toEqual(['fetch', 'reload'])
  })

  it('a failed fetch restarts nothing and names the reason', async () => {
    const c = calls({ fetchUpdateAsync: async () => { throw new Error('A file is missing on the hub') } })
    expect(await redownload(c)).toEqual({ kind: 'failed', reason: 'A file is missing on the hub' })
    expect(c.reload).not.toHaveBeenCalled()
  })

  it('a restart that throws is told too', async () => {
    expect(await redownload(calls({ reload: async () => { throw new Error('reload refused') } }))).toEqual({ kind: 'failed', reason: 'reload refused' })
  })
})
