/**
 * A dialog drawn in the tree (iOS, the platform specs run as by default) takes no answer for `DIALOG_INPUT_HOLD_MS`
 * after it appears: a spec that presses one of its buttons waits it out first. Real timers only; a spec on fake ones
 * advances them by the same constant.
 */
import { act } from '@testing-library/react'

import { DIALOG_INPUT_HOLD_MS } from '../components/ui/dialog-input-hold.js'

export async function outwaitDialogHold(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, DIALOG_INPUT_HOLD_MS + 20)
    })
  })
}
