import React, { useContext } from 'react'
import type { ViewInstance } from 'react-native'
import type { LucideIcon } from '../lib/icons.js'
import { TopInsetSpentContext } from '../navigation/shell-top-inset.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import { useToolbarBack } from '../shell/use-toolbar-back.js'
import { ScreenToolbar } from './ui/ScreenToolbar.js'

/** One glass action button on the right of the header. */
export interface HeaderAction {
  readonly id: string
  readonly icon: LucideIcon
  /** Accessible name — the action, never the state. */
  readonly label: string
  readonly onPress: () => void
  readonly active?: boolean
  readonly disabled?: boolean
  readonly testID?: string
  /** Receives the button's box, for a menu that anchors to it (`measureInWindow`). */
  readonly anchorRef?: React.Ref<ViewInstance>
  /**
   * A small dot on the icon: the control's state is narrowed away from its default (a filter is
   * on) and the closed button must say so. Drawn by the toolbar.
   */
  readonly badge?: boolean
  readonly badgeTestID?: string
  /** A short text beside the icon (the date a picker is set to). Drawn by the toolbar. */
  readonly caption?: string
  /**
   * How the button is drawn in the shell bar. `icon` (default): the glyph alone; `pill`: a 32 pt
   * chip with a small glyph and the caption (the date); `badge`: the caption only, in a bordered
   * chip (the quality tier word). The hit area stays 44 pt in every case.
   */
  readonly appearance?: 'icon' | 'pill' | 'badge'
  /**
   * Which action stays in a bar that runs out of room (higher stays; default 0). The ones that
   * do not fit go behind `⋯` (`shell/bar-fit.ts`).
   */
  readonly priority?: number
}

interface ScreenHeaderProps {
  /** App-bar title (fills the available width between the slots). Optional: the
   *  tab nav already names the active section, so list screens omit it — the bar
   *  then just provides the safe-area inset + any left/right actions. */
  readonly title?: string
  /** A second, quieter line under the title (a count, a camera name). */
  readonly subtitle?: string
  /** Glass action buttons after the title — the ONLY way a screen adds buttons here. */
  readonly actions?: readonly HeaderAction[]
  /** Non-button content after the actions (a text label, a status). */
  readonly right?: React.ReactNode
  /**
   * Back, when it is NOT just "go back": by default the toolbar's ‹ goes back (or to the owning
   * root from a cold link) on any screen below an app's root; this replaces what it does.
   */
  readonly onBack?: () => void
}

/**
 * A screen's header, DECLARED (planning#964). Under the shell frame's bar it writes the title,
 * Back and actions into that ONE bar and draws nothing — no second row. Only where the frame
 * draws no bar (a modal, the web grid builder, a route the frame does not cover) it draws the
 * same content as a `ScreenToolbar` row at the top of the page. Screens compose this instead of
 * reading insets or drawing a back/action row of their own (`no-screen-drawn-header.spec.ts`).
 */
export function ScreenHeader({ title, subtitle, actions, right, onBack }: ScreenHeaderProps) {
  const back = useToolbarBack(onBack)
  const barDrawn = useContext(TopInsetSpentContext)
  useShellHeader({ title, subtitle, back: onBack, actions, right }, barDrawn)
  if (barDrawn) return null
  return <ScreenToolbar title={title} subtitle={subtitle} onBack={back} actions={actions} right={right} />
}
