/** `deviceRuns.listRuns`: one run of an appliance, from its start to its end. What was not measured is not said. */
import { isRecord } from '../../data/cap-query.js'
import type { Translate } from '../../data/export-format.js'
import { friendlyDateLabel } from '../../lib/friendly-date.js'

const OUTCOME_KEYS = {
  completed: 'v2.devicePage.run.completed',
  aborted: 'v2.devicePage.run.aborted',
  error: 'v2.devicePage.run.error',
  unknown: 'v2.devicePage.run.unknown',
} as const

export interface DeviceRun {
  readonly id: string
  readonly startedAt: number
  readonly durationMs: number | null
  /** `null` = still running. */
  readonly outcome: keyof typeof OUTCOME_KEYS | null
  readonly program: string | null
  readonly energyKwh: number | null
}

export interface RunsPage {
  readonly runs: readonly DeviceRun[]
  readonly nextCursor: string | null
}

const isOutcome = (value: unknown): value is keyof typeof OUTCOME_KEYS => typeof value === 'string' && Object.prototype.hasOwnProperty.call(OUTCOME_KEYS, value)
const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

export function parseRuns(raw: unknown): RunsPage | null {
  if (!isRecord(raw) || !Array.isArray(raw.runs)) return null
  const runs = raw.runs.flatMap((run: unknown): readonly DeviceRun[] => {
    if (!isRecord(run) || typeof run.runId !== 'string' || typeof run.startedAt !== 'number') return []
    const detail = isRecord(run.detail) ? run.detail : {}
    return [
      {
        id: run.runId,
        startedAt: run.startedAt,
        durationMs: numberOf(run.durationMs),
        outcome: run.state === 'open' ? null : isOutcome(run.outcome) ? run.outcome : 'unknown',
        program: typeof detail.program === 'string' && detail.program !== '' ? detail.program : null,
        energyKwh: numberOf(detail.energyKwh),
      },
    ]
  })
  return { runs, nextCursor: typeof raw.nextCursor === 'string' ? raw.nextCursor : null }
}

/** "1 h 12 min", "3 h". */
export function lengthText(ms: number, t: Translate): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 60) return t('v2.devicePage.run.minutes', { minutes })
  const hours = Math.floor(minutes / 60)
  return minutes % 60 === 0 ? t('v2.devicePage.run.wholeHours', { hours }) : t('v2.devicePage.run.hours', { hours, minutes: minutes % 60 })
}

export function runTitle(run: DeviceRun, now: number, language: string, t: Translate): string {
  const day = friendlyDateLabel(run.startedAt, now, language, { today: t('v2.devicePage.history.today'), yesterday: t('v2.devicePage.history.yesterday') })
  const time = new Date(run.startedAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return `${day}, ${time}`
}

/** "Cotton · 1 h 12 min · 0.8 kWh · Completed". */
export function runFacts(run: DeviceRun, language: string, t: Translate): string {
  const length = run.durationMs === null ? null : lengthText(run.durationMs, t)
  const energy = run.energyKwh === null ? null : `${new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(run.energyKwh)} kWh`
  return [run.program, length, energy, t(run.outcome === null ? 'v2.devicePage.run.running' : OUTCOME_KEYS[run.outcome])].filter((part) => part !== null).join(' · ')
}
