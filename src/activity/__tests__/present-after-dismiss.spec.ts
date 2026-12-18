import { describe, expect, it } from 'vitest'

import { MODAL_DISMISS_SETTLE_MS, presentAfterDismiss, remainingDismissMs } from '../present-after-dismiss.js'

describe('presentAfterDismiss', () => {
  it('closes the surface, waits out its dismissal, and only then presents', async () => {
    const order: string[] = []
    const result = await presentAfterDismiss(
      async () => {
        order.push('present')
        return true
      },
      {
        dismiss: () => order.push('dismiss'),
        native: true,
        wait: async (ms) => {
          order.push(`wait:${ms}`)
        },
      },
    )
    expect(result).toBe(true)
    expect(order).toEqual(['dismiss', `wait:${MODAL_DISMISS_SETTLE_MS}`, 'present'])
  })

  it('leaves the surface alone where there is no native modal controller (the web)', async () => {
    const order: string[] = []
    await presentAfterDismiss(
      async () => order.push('present'),
      { dismiss: () => order.push('dismiss'), native: false, wait: async () => {
          order.push('wait')
        },
      },
    )
    expect(order).toEqual(['present'])
  })
})

describe('remainingDismissMs', () => {
  it('owes nothing when no dialog closed before', () => {
    expect(remainingDismissMs(null, 1000)).toBe(0)
  })
  it('owes the rest of the dismissal to a dialog that opens right after one closed', () => {
    expect(remainingDismissMs(1000, 1100)).toBe(MODAL_DISMISS_SETTLE_MS - 100)
    expect(remainingDismissMs(1000, 1000)).toBe(MODAL_DISMISS_SETTLE_MS)
  })
  it('owes nothing once the dismissal has had its time, or if the clock went back', () => {
    expect(remainingDismissMs(1000, 1000 + MODAL_DISMISS_SETTLE_MS)).toBe(0)
    expect(remainingDismissMs(1000, 500)).toBe(MODAL_DISMISS_SETTLE_MS)
  })
})
