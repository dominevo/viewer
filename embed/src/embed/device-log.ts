/**
 * device-log — one log line about a camera, sent to the host. The camera id
 * rides in `data.deviceId`, which the hub-side client-log ingest lifts into
 * `tags.deviceId` (see `host-bridge`); a line without it cannot be grouped per
 * camera.
 */
import { emitHost } from './host-bridge'

export function emitDeviceLog(
  scope: string,
  msg: string,
  deviceId: number,
  extra: Readonly<Record<string, unknown>> = {},
): void {
  emitHost({ type: 'log', scope, msg, data: { ...extra, deviceId } })
}
