/**
 * kit-controls — the viewer controls whose icon prop is a component, taken by catalog icon NAME for an app
 * (host API 24, planning#1475), the way the kit's `Row`, `MenuRow` and `EmptyState` are. Nothing is redrawn here.
 */
import React from 'react'

import { appIconFor } from '../apps/app-icons.js'
import { FilterChip as ViewerFilterChip, type FilterChipProps as ViewerFilterChipProps } from '../components/ui/FilterChip.js'
import { SheetIconButton as ViewerSheetIconButton, type SheetIconButtonProps as ViewerSheetIconButtonProps } from '../components/ui/SheetHeader.js'

/** `look` stays out: the glass chip belongs to the Library's own bar. */
export type KitFilterChipProps = Omit<ViewerFilterChipProps, 'icon' | 'look'> & {
  /** A catalog icon name; an unknown name draws the neutral Layers glyph. */
  readonly icon?: string
}

/** One facet of a filter bar, drawn as a pill that states its own selection; `icon` is a catalog icon name. */
export function FilterChip({ icon, ...rest }: KitFilterChipProps): React.JSX.Element {
  return React.createElement(ViewerFilterChip, { ...rest, ...(icon !== undefined ? { icon: appIconFor(icon) } : {}) })
}

export type KitSheetIconButtonProps = Omit<ViewerSheetIconButtonProps, 'icon'> & {
  /** A catalog icon name; an unknown name draws the neutral Layers glyph. */
  readonly icon: string
}

/** The square icon button of a sheet header or a calendar toolbar; `icon` is a catalog icon name. */
export function SheetIconButton({ icon, ...rest }: KitSheetIconButtonProps): React.JSX.Element {
  return React.createElement(ViewerSheetIconButton, { ...rest, icon: appIconFor(icon) })
}
