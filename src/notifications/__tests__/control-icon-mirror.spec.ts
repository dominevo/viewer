import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppCameraPrefs } from '../../store/camera-prefs-store.js'
import { useCameraPrefsStore } from '../../store/camera-prefs-store.js'
import { controlIconPicks, forgetWrittenControlIcons, startControlIconMirror } from '../control-icon-mirror.js'

const prefs = (byId: AppCameraPrefs['byId']): AppCameraPrefs => ({ byId, order: [] })

describe('controlIconPicks', () => {
  it('keeps only the icons the phone picked, per camera and device', () => {
    const picks = controlIconPicks(
      prefs({
        7: { accessories: { added: [], order: [], byId: { 4: { icon: 'door-closed' }, 5: { name: 'Lamp' }, 6: { icon: 'lightbulb' } } } },
        8: { localName: 'No accessories' },
        9: { accessories: { added: [3], order: [], byId: {} } },
      }),
    )
    expect(picks).toEqual({ '7': { '4': 'door-closed', '6': 'lightbulb' } })
  })
})

const warn = vi.hoisted(() => vi.fn())
vi.mock('../../lib/logger.js', () => ({ log: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

describe('startControlIconMirror', () => {
  beforeEach(() => {
    warn.mockClear()
    useCameraPrefsStore.setState({ prefs: prefs({}), hydrated: false, serverId: 'hub-a' })
  })

  const withPick = (icon: 'door-closed' | 'lightbulb'): AppCameraPrefs =>
    prefs({ 7: { accessories: { added: [], order: [], byId: { 4: { icon } } } } })

  it('writes nothing before the prefs are read, then the picks under the hub key, and again only when they change', () => {
    const write = vi.fn(async () => {})
    const stop = startControlIconMirror({ write })
    expect(write).not.toHaveBeenCalled()

    useCameraPrefsStore.setState({ prefs: withPick('door-closed'), hydrated: true })
    expect(write).toHaveBeenLastCalledWith('hub-a', { '7': { '4': 'door-closed' } })

    useCameraPrefsStore.setState({ prefs: { ...withPick('door-closed'), order: [7] } })
    expect(write).toHaveBeenCalledTimes(1)

    useCameraPrefsStore.setState({ prefs: withPick('lightbulb') })
    expect(write).toHaveBeenLastCalledWith('hub-a', { '7': { '4': 'lightbulb' } })

    useCameraPrefsStore.setState({ prefs: prefs({}) })
    expect(write).toHaveBeenLastCalledWith('hub-a', {})
    stop()
  })

  it('keeps two hubs whose camera and device ids collide apart: each write names its own hub', () => {
    const write = vi.fn(async () => {})
    const stop = startControlIconMirror({ write })
    useCameraPrefsStore.setState({ prefs: withPick('door-closed'), hydrated: true })
    // Hub B reuses camera 7 / device 4 for something else, with the SAME prefs shape.
    useCameraPrefsStore.setState({ prefs: withPick('lightbulb'), serverId: 'hub-b' })
    expect(write.mock.calls).toEqual([
      ['hub-a', { '7': { '4': 'door-closed' } }],
      ['hub-b', { '7': { '4': 'lightbulb' } }],
    ])
    // Identical picks on another hub are still that hub's own write.
    useCameraPrefsStore.setState({ prefs: withPick('lightbulb'), serverId: 'hub-c' })
    expect(write).toHaveBeenLastCalledWith('hub-c', { '7': { '4': 'lightbulb' } })
    stop()
  })

  it('writes nothing while no hub is bound', () => {
    const write = vi.fn(async () => {})
    useCameraPrefsStore.setState({ prefs: withPick('door-closed'), hydrated: true, serverId: null })
    const stop = startControlIconMirror({ write })
    expect(write).not.toHaveBeenCalled()
    stop()
  })

  it('logs a failed write and tries again on the next change of the prefs', async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error('module said no')).mockResolvedValue(undefined)
    const stop = startControlIconMirror({ write })
    useCameraPrefsStore.setState({ prefs: withPick('door-closed'), hydrated: true })
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1))
    expect(warn.mock.calls[0]?.[2]).toEqual({ error: 'module said no' })

    // The same picks again (an unrelated pref changed): the failed write is retried.
    useCameraPrefsStore.setState({ prefs: { ...withPick('door-closed'), order: [7] } })
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith('hub-a', { '7': { '4': 'door-closed' } })
    stop()
  })

  it('writes the same picks again after the native side dropped them with a hub slot', () => {
    const write = vi.fn(async () => {})
    const stop = startControlIconMirror({ write })
    useCameraPrefsStore.setState({ prefs: withPick('door-closed'), hydrated: true })
    forgetWrittenControlIcons()
    useCameraPrefsStore.setState({ prefs: { ...withPick('door-closed'), order: [7] } })
    expect(write).toHaveBeenCalledTimes(2)
    stop()
  })
})
