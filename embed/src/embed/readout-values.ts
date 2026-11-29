/**
 * readout-values — which device a pinned readout reads and how its value is
 * written, from the rows the hub published (`src/data/live-fields`, the module
 * the app's own picker uses, so a chip reads the same in both).
 *
 * Pure — no React.
 */
import { formatLiveValue, type DeviceLiveField } from '../../../src/data/live-fields'
import type { TileReadoutConfig } from './embed-grid-config'

/** Written when the hub has not answered for this field (yet). */
export const READOUT_NO_VALUE = '—'

/** The device a readout reads from: a `cameraField` is the stream's own camera. */
export function readoutDeviceId(readout: TileReadoutConfig, cameraId: number): number {
  return readout.source.kind === 'deviceField' ? readout.source.deviceId : cameraId
}

/** The text of one chip's value, in the field's own unit and precision unless
 *  the readout overrides them. */
export function readoutText(
  readout: TileReadoutConfig,
  fields: readonly DeviceLiveField[],
  words: { readonly on: string; readonly off: string } = { on: 'On', off: 'Off' },
): string {
  const match = fields.find(
    (f) => f.sectionId === readout.source.sectionId && f.key === readout.source.fieldKey,
  )
  if (match === undefined) return READOUT_NO_VALUE
  const precision = readout.precision ?? match.precision
  const unit = readout.unit ?? match.unit
  return formatLiveValue(match.value, {
    onLabel: words.on,
    offLabel: words.off,
    ...(precision !== undefined ? { precision } : {}),
    ...(unit !== undefined ? { unit } : {}),
  })
}
