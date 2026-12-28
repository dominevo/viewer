/** Opens the device page of a sample camera against a stand-in hub, for the specs beside it; their mocks stay in them. */
import React from 'react'
import type { HeroModel } from '@dominevo/types'

import { SnapshotOverviewProvider, useSnapshotVersion } from '../../../data/SnapshotOverviewProvider.js'
import { DeviceDetailBody } from '../../../screens/DeviceDetailBody.js'
import type { HubResponses } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'
import { cameraSamples } from '../../fixtures/kind-models.js'

const samples = cameraSamples()
function sample(name: string): HeroModel {
  const model = samples.get(name)
  if (model === undefined) throw new Error(`no sample ${name}`)
  return model
}

export interface Setting {
  readonly admin?: boolean
  readonly disabled?: boolean
  readonly asleep?: boolean
  readonly off?: readonly string[]
  readonly hub?: HubResponses
}

/** The app has known its cameras' pictures for a while when a page opens. */
function OnceKnown({ deviceId, children }: { readonly deviceId: number; readonly children?: React.ReactNode }): React.ReactNode {
  return useSnapshotVersion(deviceId).known ? children : null
}

export function openCameraPage(name: string, { admin = true, disabled = false, asleep = false, off = [], hub = {} }: Setting = {}): void {
  const model = sample(name)
  const id = model.deviceId
  const takenAt = Date.now() - 2 * 60_000
  const body = React.createElement(DeviceDetailBody, { deviceId: id, deviceName: model.name })
  mountScreen(React.createElement(SnapshotOverviewProvider, { deviceIds: [id], enabled: true }, React.createElement(OnceKnown, { deviceId: id }, body)), {
    hub: {
      'auth.me': { id: 'u2', username: 'tester', isAdmin: admin },
      'deviceManager.listAll': [{ id, name: model.name, type: 'camera', online: true, features: [], disabled }],
      'deviceManager.getBindings': { entries: [] },
      'heroLayout.getHeroModel': model,
      'snapshot.getSnapshotOverview': [{ deviceId: id, lastCapturedAt: takenAt, cacheAgeMs: 0, etag: 'e' }],
      'snapshot.getSnapshotLinks': [{ deviceId: id, url: `/addon/snapshot/link/${id}.jpg?sig=x`, capturedAt: takenAt, ageMs: 0, width: 960, neverCaptured: false, sleeping: asleep, stateReason: asleep ? 'sleeping' : null, battery: asleep, expiresAt: Date.now() + 120_000 }],
      'pipelineOrchestrator.getCameraSwitches': { deviceId: id, switches: ['recording', 'audio-analysis', 'privacy-mask'].map((key) => ({ id: key, label: key, costWhenOff: '', available: true, unavailableReason: null, enabled: !off.includes(key), warning: null })) },
      ...hub,
    },
  })
}

/** The pictures drawn: the address each was given. */
export const painted = (): readonly string[] => [...document.querySelectorAll('[data-testid^="expo-image:"]')].map((node) => node.getAttribute('data-testid') ?? '')
