/**
 * option-row-model — the four states of an `OptionRow`, pure.
 *
 * Right and wrong are never colour alone: each has its own shape (a check, a cross) AND a word the row draws and
 * the screen reader speaks.
 */
export const OPTION_STATES = ['idle', 'chosen', 'right', 'wrong'] as const
export type OptionState = (typeof OPTION_STATES)[number]

export type OptionIndicator = 'ring' | 'dot' | 'check' | 'cross'

export function optionIndicator(state: OptionState): OptionIndicator {
  switch (state) {
    case 'idle':
      return 'ring'
    case 'chosen':
      return 'dot'
    case 'right':
      return 'check'
    case 'wrong':
      return 'cross'
  }
}

/** The i18n key of the word a state is named by; `idle` has none. */
export function optionWordKey(state: OptionState): 'v2.kit.option.chosen' | 'v2.kit.option.right' | 'v2.kit.option.wrong' | null {
  switch (state) {
    case 'idle':
      return null
    case 'chosen':
      return 'v2.kit.option.chosen'
    case 'right':
      return 'v2.kit.option.right'
    case 'wrong':
      return 'v2.kit.option.wrong'
  }
}
