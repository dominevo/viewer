import { describe, expect, it } from 'vitest'

import { MODAL_DISMISS_SETTLE_MS, presentAfterDismiss } from '../present-after-dismiss.js'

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
