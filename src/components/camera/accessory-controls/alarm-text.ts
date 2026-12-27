/** The lines an alarm panel leaves on screen: who refuses the arm, who is left out, why a command failed. */
import type { NcAlarmOpenDevice } from '../../../data/nc-alarm.js'
import { alarmRefusalLine, capRefusalDevices, type AlarmBypassedView, type AlarmExcludedView } from './alarm-control-model.js'

type Translate = (key: string, options?: Record<string, unknown>) => string

function devicesLine(devices: readonly NcAlarmOpenDevice[], t: Translate): string {
  return devices
    .map((d) => `${d.name !== '' ? d.name : t('v2.accessories.deviceFallback', { id: d.deviceId })} (${d.state})`)
    .join(', ')
}

/** A refused arm's line; one naming no device says so in words of its own. */
export function refusalText(blocking: readonly NcAlarmOpenDevice[], t: Translate): string {
  const line = alarmRefusalLine(blocking)
  return line.key === 'v2.accessories.alarmRefusedNone'
    ? t(line.key)
    : t(line.key, { devices: devicesLine(line.devices, t) })
}

export function excludedLine(devices: readonly AlarmExcludedView[], t: Translate): string {
  return devices
    .map((d) => (d.name !== '' ? d.name : t('v2.accessories.deviceFallback', { id: d.deviceId })))
    .join(', ')
}

/** "Back door (2 triggers dropped), Garage" — the count only where something was dropped. */
export function bypassedLine(inputs: readonly AlarmBypassedView[], t: Translate): string {
  return inputs
    .map((b) => {
      const name = b.name !== '' ? b.name : t('v2.accessories.deviceFallback', { id: b.deviceId })
      return b.dropped > 0
        ? t('v2.accessories.alarmBypassedInput', {
            name,
            dropped: t('v2.accessories.alarmBypassedDropped', { count: b.dropped }),
          })
        : name
    })
    .join(', ')
}

/** The cap path's failure: a readable refusal in our words, anything else verbatim. */
export function capProblem(error: string | null, t: Translate): string | null {
  if (error === null) return null
  const devices = capRefusalDevices(error)
  return devices !== null ? t('v2.accessories.alarmRefusedCap', { devices }) : error
}
