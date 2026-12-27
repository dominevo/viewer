/** Where notifications are sent, on its page (planning#1422): whether the last one went, when, what waits, and a test. */
import { z } from 'zod'

import { implementsMethod, type StatusAnswer } from './kind-status.js'
import { actionControl, kindRow, same, type KindContext, type KindPart } from './kind-view.js'

const NotifierSchema = z.object({ lastSentAt: z.number(), lastError: z.string().nullable(), queueDepth: z.number() })
/** The product's name: the title of the test, as the web card sends it. */
const TEST_TITLE = 'Dominevo'

export function notifierView(status: unknown, answer: StatusAnswer, { word, admin, mayCommand }: KindContext): KindPart | undefined {
  const parsed = NotifierSchema.safeParse(status)
  if (!parsed.success) return undefined
  const { lastSentAt, lastError, queueDepth } = parsed.data
  const say = (key: string): string => word(`v2.devicePage.notifier.${key}`)
  const failed = lastError !== null && lastError !== ''
  // The hub takes a message from an administrator only.
  const tests = admin && mayCommand && implementsMethod(answer, 'notifier', 'send')
  return {
    headline: say(failed ? 'failed' : 'ready'),
    problem: failed ? lastError : null,
    look: failed ? { state: 'alert', tone: 'danger' } : { state: 'on', tone: 'primary' },
    groups: [
      {
        key: 'deliveries',
        title: say('deliveries'),
        rows: [lastSentAt > 0 ? kindRow('lastSent', say('lastSent'), null, lastSentAt) : kindRow('lastSent', say('lastSent'), say('neverSent')), kindRow('queued', say('queued'), String(queueDepth))],
      },
    ],
    rows: tests ? [{ id: 'control', icon: 'send', status: null, controls: [actionControl({ id: 'notifier.test', label: same(say('test')), icon: 'send', call: { cap: 'notifier', method: 'send', args: { title: TEST_TITLE, body: say('testBody') } }, emphasis: 'normal', confirm: null })] }] : [],
  }
}
