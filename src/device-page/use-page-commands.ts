/**
 * use-page-commands — the one sender of a device page: which command is running, which one failed and why.
 *
 * One command at a time, and every one passes `commandRule` and the model's own question first: a control only says what it
 * wants. The value that was sent stays on its control (`shown`) until the device reports another one, or for
 * `SENT_VALUE_WAIT_MS` after the hub took the command; then the device is read again and its own value is shown. A refusal
 * lets go of it at once, keeps the hub's own reason and is shown at the control it belongs to.
 *
 * A yes is sent only if the page still offers the control when it comes (`still-offered.ts`): the device may have moved on.
 * One that is not sent is said in a dialog, not at its control: that is often what the device no longer has.
 *
 * A question belongs to the page on screen: leaving the page withdraws it, and it never comes back. A feed does not: what is
 * known of the last one outlives the page (`feed-memory.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HeroAction, HeroCall, HeroModel } from '@dominevo/types'

import { fireControlHaptic } from '../components/camera/accessory-controls/control-atoms.js'
import { useConfirm, useNotice, type ConfirmOptions } from '../components/ui/confirm.js'
import type { CommandOutcome } from '../data/use-accessory-controls.js'
import { heroLocale, heroText } from '../hero/hero-view.js'
import { useHeroCaller } from '../hero/use-hero.js'
import { log } from '../lib/logger.js'
import { useActiveServerId } from '../store/server-scope.js'
import { commandRule, dispensesFood, type CommandedCall } from './command-safety.js'
import { BAND_ID, type BandEnds } from './climate-part.js'
import { claimFeed, endFeed, feedIsKnown, feedIsSent, feedKey, useFeedMemory } from './feed-memory.js'
import { callWithValue, type ValueControl } from './hero-args.js'
import { asReported } from './page-compose.js'
import { pageView } from './page-model.js'
import type { Reading } from './page-parts.js'
import { statedToAsk } from './stated-fields.js'
import { isAwaited, reportedValue, switchedBy, withSentValues, type SentValue } from './sent-value.js'
import { isStillOffered } from './still-offered.js'

/** A motor or a cloud needs a few seconds to say where it is. */
export const SENT_VALUE_WAIT_MS = 5_000

export interface PageCommands {
  /** The control whose command is running; the others wait. */
  readonly runningId: string | null
  readonly failed: { readonly id: string; readonly reason: string } | null
  /** The model to draw: the device's, with what was just sent and not reported yet. */
  readonly shown: HeroModel
  /** `linked`: a link asked for it, so the person is always asked. */
  readonly run: (id: string, action: HeroAction, linked?: boolean) => Promise<void>
  readonly set: (control: ValueControl, value: string | number) => Promise<void>
  /** The two setpoints of a climate device, sent by one `call` and held like any other value. */
  readonly setBand: (label: string, call: HeroCall, ends: BandEnds) => Promise<void>
  /** Whether a command this sender does not send itself (the timer's) may go: asks where it has to. `id`: the control the page must still offer. */
  readonly allow: (label: string, call: CommandedCall, id?: string) => Promise<boolean>
  /** Says that a yes was not followed because the device had moved on, where the block that sends found it out itself. */
  readonly tellChanged: (label: string, call: CommandedCall) => void
  /** Food was just dispensed, or may have been: no more can be. */
  readonly resting: boolean
  /** The last feed ended without the hub saying that it was done: the food may have come out. */
  readonly feedUnknown: boolean
  /** Reads the device again, after a command this sender did not send itself. */
  readonly refresh: () => Promise<void>
}

interface ConfirmKeys {
  readonly title: string
  readonly message: string
  readonly action: string
}

const CONFIRM_KEYS = {
  'off-while-running': { title: 'v2.devicePage.confirm.offWhileRunning.title', message: 'v2.devicePage.confirm.offWhileRunning.message', action: 'v2.devicePage.confirm.offWhileRunning.action' },
  unlock: { title: 'v2.devicePage.confirm.unlock.title', message: 'v2.devicePage.confirm.unlock.message', action: 'v2.devicePage.confirm.unlock.action' },
  install: { title: 'v2.devicePage.confirm.install.title', message: 'v2.devicePage.confirm.install.message', action: 'v2.devicePage.confirm.install.action' },
  press: { title: 'v2.devicePage.confirm.press.title', message: 'v2.devicePage.confirm.press.message', action: 'v2.devicePage.confirm.press.action' },
} as const satisfies Record<NonNullable<HeroAction['confirm']>, ConfirmKeys>

export interface PageCommandsInput {
  readonly model: HeroModel
  readonly name: string
  /** How the number of a setting is shown; it is sent as the device reports it. `null` = as it is. */
  readonly reading?: Reading | null
  /** On screen: a question is asked only then. */
  readonly active: boolean
  /** The feeder itself says it is dispensing: the feed whose end was not known did go through. */
  readonly dispensing?: boolean
  /** What a kind read from its own capability takes no press for now; absent = the model says it. */
  readonly held?: ReadonlySet<string>
}

interface Request {
  readonly label: string
  readonly call: CommandedCall
  readonly confirm: HeroAction['confirm']
  /** The hub says this control asks, though the page has no rule for it. */
  readonly asks?: boolean
  readonly linked: boolean
  /** The word on the button that says yes. */
  readonly yes: string
}

export function usePageCommands({ model, name, reading = null, active, dispensing = false, held }: PageCommandsInput): PageCommands {
  const { t, i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const confirm = useConfirm()
  const notice = useNotice()
  const { deviceId, type, role } = model
  const { sendCall, refresh, error } = useHeroCaller(deviceId)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [lastId, setLastId] = useState<string | null>(null)
  const [sent, setSent] = useState<readonly SentValue[]>([])
  const busy = useRef(false)
  const feeder = feedKey(useActiveServerId(), deviceId)
  const fed = useFeedMemory(({ feeds }) => feeds[feeder])
  const feedUnknown = fed?.unknown === true
  // A feed sent by a page that was closed meanwhile is still on its way.
  const resting = fed?.stage === 'resting' || (fed?.stage === 'sending' && runningId === null)
  // The feeder may say so before the feed has ended here: both orders clear it.
  useEffect(() => {
    if (dispensing && feedUnknown) feedIsKnown(feeder)
  }, [dispensing, feedUnknown, feeder])
  // After the rest the feeder has had the time to say what it did.
  const wasResting = useRef(resting)
  useEffect(() => {
    if (wasResting.current && !resting) void refresh()
    wasResting.current = resting
  }, [refresh, resting])
  const latest = useRef(model)
  latest.current = model
  const heldNow = useRef(held)
  useEffect(() => {
    heldNow.current = held
  }, [held])

  const visit = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!active) return undefined
    const here = new AbortController()
    visit.current = here
    return () => here.abort()
  }, [active])

  const waits = useRef<ReadonlySet<ReturnType<typeof setTimeout>> | null>(new Set())
  useEffect(() => {
    waits.current ??= new Set()
    return () => {
      waits.current?.forEach(clearTimeout)
      waits.current = null
    }
  }, [])
  // A report ends the wait for good: the same old value later is the device's own.
  useEffect(() => {
    if (sent.some((s) => !isAwaited(model, s))) setSent(sent.filter((s) => isAwaited(model, s)))
  }, [model, sent])

  const letGo = useCallback((value: SentValue): void => setSent((all) => all.filter((s) => s !== value)), [])
  const hold = useCallback((value: SentValue): void => setSent((all) => [...all.filter((s) => s.id !== value.id), value]), [])
  const letGoLater = useCallback(
    (value: SentValue): void => {
      if (waits.current === null) return
      const wait = setTimeout(() => {
        letGo(value)
        void refresh()
      }, SENT_VALUE_WAIT_MS)
      waits.current = new Set([...waits.current, wait])
    },
    [letGo, refresh],
  )

  /** `null` = nothing to ask. */
  const questionOf = useCallback(
    ({ label, call, confirm: own, asks = false, linked, yes }: Request): ConfirmOptions | 'never' | null => {
      const rule = commandRule({ type, role }, call)
      if (rule === 'never') {
        log.warn('device-page', 'command refused: this device takes no position', { tags: { deviceId }, call: `${call.cap}.${call.method}` })
        return 'never'
      }
      // A garage, a gate and a door are asked for by name, also when the hub states the question too.
      const named = own === 'press' && rule === 'ask'
      if (own !== null && !linked && !named) {
        const words = CONFIRM_KEYS[own]
        return { title: t(words.title), message: t(words.message), confirmLabel: t(words.action), destructive: own === 'off-while-running' }
      }
      return rule === 'run' && !linked && !asks ? null : { title: `${label}: ${name}`, message: t(CONFIRM_KEYS.press.message), confirmLabel: yes }
    },
    [deviceId, name, role, t, type],
  )
  const tellChanged = useCallback(
    (label: string, { cap, method }: CommandedCall): void => {
      log.warn('device-page', 'not sent: the device changed while the question was open', { tags: { deviceId }, call: `${cap}.${method}` })
      notice({ title: `${label}: ${name}`, message: t('v2.devicePage.changedMeanwhile') })
    },
    [deviceId, name, notice, t],
  )
  const ask = useCallback(
    /** `ids`: the control it is asked at; none for a command that belongs to no control of the page's model. */
    async (question: ConfirmOptions | 'never', { label, call }: Pick<Request, 'label' | 'call'>, ids: readonly string[] = []): Promise<boolean> => {
      const here = visit.current
      if (question === 'never' || here === null) return false
      const asked = pageView(latest.current, locale)
      if (!(await confirm({ ...question, signal: here.signal })) || here.signal.aborted) return false
      const now = pageView(latest.current, locale)
      const offered = !now.offline && ids.every((id) => isStillOffered(id, asked, now, heldNow.current ?? now.held))
      if (!offered) tellChanged(label, call)
      return offered
    },
    [confirm, locale, tellChanged],
  )

  const send = useCallback(
    async (id: string, call: HeroCall, value: { readonly id: string; readonly value: SentValue['value']; readonly at: 'once' | 'after' } | null): Promise<CommandOutcome> => {
      if (busy.current) return 'not-sent'
      busy.current = true
      setRunningId(id)
      setLastId(id)
      const kept: SentValue | null = value === null ? null : { id: value.id, value: value.value, over: reportedValue(latest.current, value.id) }
      if (kept !== null && value?.at === 'once') hold(kept)
      try {
        const outcome = await sendCall(call)
        if (kept === null) return outcome
        if (outcome !== 'done') letGo(kept)
        else {
          if (value?.at === 'after') hold(kept)
          letGoLater(kept)
        }
        return outcome
      } finally {
        busy.current = false
        setRunningId(null)
      }
    },
    [hold, letGo, letGoLater, sendCall],
  )

  const run = useCallback(
    async (id: string, action: HeroAction, linked = false): Promise<void> => {
      const label = heroText(action.label, locale)
      const press = async (onSend?: () => void): Promise<CommandOutcome> => {
        const question = questionOf({ label, call: action.call, confirm: action.confirm, linked, yes: label })
        if (question !== null && !(await ask(question, { label, call: action.call }, [id, action.id]))) return 'not-sent'
        fireControlHaptic('action')
        onSend?.()
        const switched = switchedBy(latest.current, action.id)
        // A button that turns on becomes the one that turns off: not under the spinner of the first.
        return send(id, action.call, switched === null ? null : { ...switched, at: 'after' })
      }
      if (!dispensesFood(action.call)) return void (await press())
      const claim = claimFeed(feeder)
      if (claim === null) return
      let outcome: CommandOutcome = 'unanswered'
      try {
        outcome = await press(() => feedIsSent(feeder, claim))
      } finally {
        if (outcome === 'unanswered') setLastId(null)
        endFeed(feeder, claim, outcome)
      }
    },
    [ask, feeder, locale, questionOf, send],
  )

  const set = useCallback(
    async (control: ValueControl, value: string | number): Promise<void> => {
      const label = heroText(control.label, locale)
      const question = questionOf({ label, call: control.call, confirm: null, asks: statedToAsk(control), linked: false, yes: t(CONFIRM_KEYS.press.action) })
      if (question !== null && !(await ask(question, { label, call: control.call }, [control.id]))) return
      fireControlHaptic('tap')
      await send(control.id, callWithValue(control, asReported(reading, control.id, value)), { id: control.id, value, at: 'once' })
    },
    [ask, locale, questionOf, reading, send, t],
  )

  const setBand = useCallback(
    async (label: string, call: HeroCall, ends: BandEnds): Promise<void> => {
      const question = questionOf({ label, call, confirm: null, linked: false, yes: t(CONFIRM_KEYS.press.action) })
      if (question !== null && !(await ask(question, { label, call }, [BAND_ID]))) return
      fireControlHaptic('tap')
      await send(BAND_ID, call, { id: BAND_ID, value: ends, at: 'once' })
    },
    [ask, questionOf, send, t],
  )

  const allow = useCallback(
    async (label: string, call: CommandedCall, id?: string): Promise<boolean> => {
      const question = questionOf({ label, call, confirm: null, linked: false, yes: t(CONFIRM_KEYS.press.action) })
      return question === null || ask(question, { label, call }, id === undefined ? [] : [id])
    },
    [ask, questionOf, t],
  )

  const shown = useMemo(() => withSentValues(model, sent), [model, sent])
  return { runningId, failed: error !== null && lastId !== null ? { id: lastId, reason: error } : null, shown, resting, feedUnknown, run, set, setBand, allow, tellChanged, refresh }
}
