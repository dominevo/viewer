/**
 * The words of a picked device or value, the same wherever it is written (a field's chip, a gauge end's row): "Name ›
 * value", "(offline)" when the hub says so, "not found" only when the hub answered that it is, and "Device #id" until
 * then. Never a made-up name. Pure — no React.
 */
import type { PickedDescription } from './device-value-picker-model.js'

const UI = 'v2.deviceValuePicker'

export type PickedLabelT = (key: string, options?: Record<string, unknown>) => string

export function pickedLabel(d: PickedDescription, t: PickedLabelT, withReading: boolean): string {
  if (d.status === 'gone') return t(`${UI}.gone`, { id: d.deviceId })
  const name = d.deviceName ?? t(`${UI}.deviceId`, { id: d.deviceId })
  const value = d.valueName !== null ? `${name} › ${d.valueName}` : name
  const reading = withReading && d.reading !== null ? `${value} · ${d.reading}` : value
  return d.status === 'offline' ? `${reading} (${t(`${UI}.offline`)})` : reading
}
