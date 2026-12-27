/** A firmware update on its page (planning#1422): both versions, the step of an install, and the install itself. */
import { implementsMethod, UpdateSchema, type StatusAnswer } from './kind-status.js'
import { actionControl, DASH, kindRow, same, type KindContext, type KindPart } from './kind-view.js'

const STEPS: Readonly<Record<string, 'sending' | 'ready' | 'waiting' | 'applying' | null>> = {
  DELIVER_FIRMWARE_IMAGE: 'sending',
  READY_FOR_UPDATE: 'ready',
  DO_UPDATE_PENDING: 'waiting',
  PERFORMING_UPDATE: 'applying',
  // These only repeat the headline.
  UP_TO_DATE: null,
  NEW_FIRMWARE_AVAILABLE: null,
  IDLE: null,
  UNKNOWN: null,
  ON: null,
  OFF: null,
}

/** What a backend names when it has no firmware file: no version at all. */
const NO_FIRMWARE = '0.0.0'
const versionOf = (raw: string | null): string | null => (raw === '' || raw === NO_FIRMWARE ? null : raw)

/** A word nobody translated is written as words, never as a code. */
function stepText(raw: string | null, word: KindContext['word']): string | null {
  const key = raw?.trim().toUpperCase() ?? ''
  if (key === '') return null
  if (Object.prototype.hasOwnProperty.call(STEPS, key)) return STEPS[key] == null ? null : word(`v2.devicePage.update.step.${STEPS[key]}`)
  const text = key.replace(/[_\-\s]+/g, ' ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function updateView(status: unknown, answer: StatusAnswer, { word, admin, mayCommand }: KindContext): KindPart | undefined {
  const parsed = UpdateSchema.safeParse(status)
  if (!parsed.success) return undefined
  const { inProgress, state } = parsed.data
  const currentVersion = versionOf(parsed.data.currentVersion)
  const availableVersion = versionOf(parsed.data.availableVersion)
  // The capability's own rule (`hasFirmwareUpdate`), which the types this app may import do not carry.
  const pending = currentVersion !== null && availableVersion !== null && availableVersion !== currentVersion
  const step = stepText(state, word)
  const label = word('v2.devicePage.update.install')
  // The hub takes the install from an administrator only.
  const offered = pending && !inProgress && admin && mayCommand && implementsMethod(answer, 'update', 'installUpdate')
  return {
    headline: inProgress ? word('v2.devicePage.update.installing') : pending ? word('v2.devicePage.update.available') : currentVersion === null || availableVersion === null ? DASH : word('v2.devicePage.update.current'),
    groups: [
      {
        key: 'versions',
        title: word('v2.devicePage.update.versions'),
        rows: [
          kindRow('installed', word('v2.devicePage.update.installed'), currentVersion),
          kindRow('available', word('v2.devicePage.update.latest'), availableVersion),
          ...(step === null ? [] : [kindRow('step', word('v2.devicePage.phase'), step)]),
        ],
      },
    ],
    rows: offered ? [{ id: 'update', icon: 'download', status: null, controls: [actionControl({ id: 'update.install', label: same(label), icon: 'download', call: { cap: 'update', method: 'installUpdate', args: {} }, emphasis: 'primary', confirm: 'install' })] }] : [],
  }
}
