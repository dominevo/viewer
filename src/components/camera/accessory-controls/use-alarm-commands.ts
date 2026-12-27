/**
 * use-alarm-commands — arming and disarming one panel, for every surface that offers it: which path a command takes
 * (`alarm-control-model.ts`), one command at a time per side, and what came of it. A code is passed on to the hub and kept
 * nowhere.
 */
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAlarmStatus, useCapMutator, type AlarmArmMode } from '../../../data/use-accessory-controls.js'
import { useAdminVerdict } from '../../../data/use-me.js'
import type { NcAlarmArmOutcome } from '../../../data/nc-alarm.js'
import {
  useNcAlarmRow,
  useNcArmAlarm,
  useNcArmAlarmAnyway,
  useNcDisarmAlarm,
} from '../../../data/use-nc-alarm.js'
import { useNcErrorText } from '../../notifications/use-nc-error-text.js'
import { alarmControlModel, type AlarmControlModel } from './alarm-control-model.js'
import { capProblem } from './alarm-text.js'

/** An nc arm outcome and when it arrived (compared with the live view's fetch time). */
interface TimedOutcome {
  readonly outcome: NcAlarmArmOutcome
  readonly at: number
}

/** Stamp an outcome on ARRIVAL — called from a mutation callback, never during render. */
function stampOutcome(outcome: NcAlarmArmOutcome): TimedOutcome {
  return { outcome, at: Date.now() }
}

export interface AlarmCommands {
  readonly model: AlarmControlModel
  readonly loading: boolean
  readonly armBusy: boolean
  readonly disarmBusy: boolean
  readonly busy: boolean
  /** Why the last command did not go through, on either path. */
  readonly problems: readonly string[]
  /** `false` = nothing was sent: it is not known which way it goes, or one is still on its way. */
  readonly arm: (mode: AlarmArmMode, code?: string | null) => boolean
  readonly armAnyway: (refusalId: string) => void
  /** `false` = nothing was sent: one is still on its way. */
  readonly disarm: (code?: string | null) => boolean
}

/** `onSettled`: a command was answered, whatever the answer. */
export function useAlarmCommands(deviceId: number, online: boolean, onSettled?: () => void): AlarmCommands {
  const { t } = useTranslation()
  const errorText = useNcErrorText('command')
  const status = useAlarmStatus(deviceId, online)
  const verdict = useAdminVerdict()
  const nc = useNcAlarmRow(deviceId)
  const armMutator = useCapMutator(deviceId)
  const disarmMutator = useCapMutator(deviceId)
  const ncArm = useNcArmAlarm()
  const ncArmAnyway = useNcArmAlarmAnyway()
  const ncDisarm = useNcDisarmAlarm()
  const [last, setLast] = useState<TimedOutcome | null>(null)
  const [ncError, setNcError] = useState<Error | null>(null)
  const armInFlight = useRef(false)
  const disarmInFlight = useRef(false)

  const model = alarmControlModel({
    status: status.data ?? null,
    ncLive: nc.live,
    ncLiveAt: nc.liveAt,
    ncPanel: nc.lookup,
    verdict,
    deviceId,
    lastOutcome: last?.outcome ?? null,
    lastOutcomeAt: last?.at ?? null,
  })

  const { refetch } = status
  const settleArm = useCallback(() => {
    armInFlight.current = false
    void refetch()
    onSettled?.()
  }, [onSettled, refetch])
  const settleDisarm = useCallback(() => {
    disarmInFlight.current = false
    void refetch()
    onSettled?.()
  }, [onSettled, refetch])

  /** Single flight for one side: false when that side is already in flight. */
  const claim = (lock: { current: boolean }): boolean => {
    if (lock.current) return false
    lock.current = true
    setNcError(null)
    return true
  }

  const armHandlers = {
    // Stamped on arrival: the live view fetched before it must not overrule it.
    onSuccess: (outcome: NcAlarmArmOutcome) => setLast(stampOutcome(outcome)),
    onError: setNcError,
    onSettled: settleArm,
  }

  const arm = (mode: AlarmArmMode, code: string | null = null): boolean => {
    if (model.armPath === null || !claim(armInFlight)) return false
    // Only the cap takes a code.
    if (model.armPath === 'nc' && code === null) {
      ncArm.mutate(mode, armHandlers)
      return true
    }
    void armMutator.run('alarmPanel', 'arm', code === null ? { mode } : { mode, code }).then(settleArm)
    return true
  }

  const armAnyway = (refusalId: string): void => {
    if (!claim(armInFlight)) return
    ncArmAnyway.mutate(refusalId, armHandlers)
  }

  const disarm = (code: string | null = null): boolean => {
    if (!claim(disarmInFlight)) return false
    setLast(null)
    if (model.disarmPath === 'nc' && code === null) {
      ncDisarm.mutate(undefined, { onError: setNcError, onSettled: settleDisarm })
      return true
    }
    void disarmMutator.run('alarmPanel', 'disarm', code === null ? {} : { code }).then(settleDisarm)
    return true
  }

  const disarmBusy = disarmMutator.pending || ncDisarm.isPending
  const armBusy = armMutator.pending || ncArm.isPending || ncArmAnyway.isPending || disarmBusy
  // Both paths' failures: a path that flipped must not hide the other's.
  const problems = [errorText(ncError), capProblem(armMutator.error, t), capProblem(disarmMutator.error, t)].filter(
    (p, i, all): p is string => p !== null && all.indexOf(p) === i,
  )
  return { model, loading: status.isLoading && !status.data, armBusy, disarmBusy, busy: armBusy || disarmBusy, problems, arm, armAnyway, disarm }
}
