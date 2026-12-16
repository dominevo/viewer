import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppCameraPrefs } from '../../store/camera-prefs-store.js'
import { useCameraPrefsStore } from '../../store/camera-prefs-store.js'
import { controlIconPicks, startControlIconMirror } from '../control-icon-mirror.js'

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

describe('startControlIconMirror', () => {
  beforeEach(() => {
    useCameraPrefsStore.setState({ prefs: prefs({}), hydrated: false, serverId: 'hub-a' })
  })

  const withPick = (icon: 'door-closed' | 'lightbulb'): AppCameraPrefs =>
    prefs({ 7: { accessories: { added: [], order: [], byId: { 4: { icon } } } } })

  it('writes nothing before the prefs are read, then the picks, and again only when they change', () => {
    const write = vi.fn(async () => {})
    const stop = startControlIconMirror({ write })
    expect(write).not.toHaveBeenCalled()

    useCameraPrefsStore.setState({ prefs: withPick('door-closed'), hydrated: true })
    expect(write).toHaveBeenLastCalledWith({ '7': { '4': 'door-closed' } })

    useCameraPrefsStore.setState({ prefs: { ...withPick('door-closed'), order: [7] } })
    expect(write).toHaveBeenCalledTimes(1)

    useCameraPrefsStore.setState({ prefs: withPick('lightbulb') })
    expect(write).toHaveBeenLastCalledWith({ '7': { '4': 'lightbulb' } })

    useCameraPrefsStore.setState({ prefs: prefs({}) })
    expect(write).toHaveBeenLastCalledWith({})
    stop()
  })
})
