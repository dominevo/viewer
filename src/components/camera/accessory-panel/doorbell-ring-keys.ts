/** The words of the doorbell choices, shared by the rows and their sheet. */
import type { RingBlock, RingChoice } from '../../../data/doorbell-ring.js'

interface ChoiceKeys {
  readonly label: string
  readonly detail: string
}

export const RING_CHOICE_KEYS: Readonly<Record<RingChoice, ChoiceKeys>> = {
  off: { label: 'v2.doorbellRing.choice.off', detail: 'v2.doorbellRing.detail.off' },
  notification: { label: 'v2.doorbellRing.choice.notification', detail: 'v2.doorbellRing.detail.notification' },
  call: { label: 'v2.doorbellRing.choice.call', detail: 'v2.doorbellRing.detail.call' },
  both: { label: 'v2.doorbellRing.choice.both', detail: 'v2.doorbellRing.detail.both' },
}

export const RING_BLOCK_KEYS: Readonly<Record<RingBlock | 'no-notification', string>> = {
  'cannot-be-called': 'v2.doorbellRing.blocked.cannotBeCalled',
  'calls-only': 'v2.doorbellRing.blocked.callsOnly',
  'no-notification': 'v2.doorbellRing.blocked.noNotification',
}
