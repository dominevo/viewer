/**
 * How long a question drawn in the tree (iOS) ignores every answer, counted from
 * the moment it is on screen: per question, and again when it moves to another
 * host. Longer than a double tap, so a second tap of the gesture that raised or
 * answered the previous question never answers this one.
 */
export const DIALOG_INPUT_HOLD_MS: number = 350
