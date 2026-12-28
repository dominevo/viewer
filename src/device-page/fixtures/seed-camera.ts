// i18n-ok-file: invented answers for the screenshots of a camera's page; never shown to an operator
/** What the page of a camera reads besides its model, put in the cache for a sample: its picture's age, its sleep, its functions, whether it is in service. */
import type { QueryClient } from '@tanstack/react-query'
import type { HeroModel } from '@dominevo/types'

import type { CameraSwitchRow } from '../../data/camera-switches.js'
import type { DeviceIdentity } from '../../data/device-detail-status.js'
import { cameraSwitchesKey } from '../../data/use-camera-switches.js'
import { snapshotLinkTargetKey, type SnapshotLinkRow } from '../../data/use-snapshot-links.js'
import { STILL_WIDTH } from '../camera/use-camera-still.js'

const MINUTE = 60_000
/** The samples whose state is not in the model: the same model, and what the page reads besides it. */
export const CAMERA_ASLEEP = 'cameraAsleep'
export const CAMERA_OFF = 'cameraOff'
export const CAMERA_MODEL_OF: Readonly<Record<string, string>> = { [CAMERA_ASLEEP]: 'cameraDoorbell', [CAMERA_OFF]: 'camera' }

const functionRow = (id: string, enabled: boolean): CameraSwitchRow => ({ id, label: id, costWhenOff: '', available: true, unavailableReason: null, enabled, warning: null })

export function seedCamera(client: QueryClient, model: HeroModel, sample: string, now: number): void {
  const id = model.deviceId
  const asleep = sample === CAMERA_ASLEEP
  const capturedAt = now - (model.state === 'offline' ? 120 : asleep ? 18 : 2) * MINUTE
  client.setQueryData(['v2', 'snapshot-overview', [id]], { supported: true, byId: { [id]: { deviceId: id, lastCapturedAt: capturedAt, cacheAgeMs: 0, etag: null } } })
  const key = snapshotLinkTargetKey({ deviceId: id, width: STILL_WIDTH })
  const row: SnapshotLinkRow = {
    deviceId: id, url: null, capturedAt, ageMs: now - capturedAt, width: STILL_WIDTH, neverCaptured: false, sleeping: asleep,
    stateReason: asleep ? 'sleeping' : null, battery: asleep, expiresAt: null, observedAt: now,
  }
  client.setQueryData(['v2', 'snapshot-links', [key]], { supported: true, byTarget: { [key]: row } })
  client.setQueryData(cameraSwitchesKey(id), { deviceId: id, switches: [functionRow('recording', !asleep), functionRow('privacy-mask', false)] })
  const identity: DeviceIdentity = {
    id, name: model.name, type: model.type, online: model.state !== 'offline', features: [], provider: null, parentDeviceId: null,
    reachability: model.state === 'offline' ? 'offline' : 'online', seenAt: null, identifiers: undefined, disabled: sample === CAMERA_OFF,
  }
  client.setQueryData(['v2', 'device-identity', id], identity)
}
