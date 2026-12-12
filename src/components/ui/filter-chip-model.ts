/** What a `FilterChip` announces, pure. Only a toggle (a button or a tab) states `selected`; a chip that merely opens a menu does not. */
export interface ChipAccessibilityState {
  readonly disabled: boolean
  readonly selected?: boolean
}

export function chipAccessibilityState(role: 'button' | 'tab', menu: boolean, disabled: boolean, active: boolean): ChipAccessibilityState {
  if (role === 'tab') return { disabled, selected: active }
  return menu ? { disabled } : { disabled, selected: active }
}
