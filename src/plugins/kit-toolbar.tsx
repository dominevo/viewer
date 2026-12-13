/**
 * kit-toolbar — `ScreenToolbar` as the viewer kit hands it to a plugin app (planning#956, #964).
 * A plugin names an action's icon by a string (`KitIconName`) because it cannot import the
 * viewer's icon set. Under the shell's bar the toolbar draws NOTHING of its own: its title,
 * subtitle, Back and actions are declared into the ONE shell bar over the plugin (one bar, no
 * second row). Only where no bar is drawn (a plugin that took the whole window) it draws the same
 * content as a row (`components/ui/ScreenToolbar`).
 */
import React, { useContext, useMemo } from 'react'

import { ScreenToolbar as Toolbar } from '../components/ui/ScreenToolbar.js'
import { TopInsetSpentContext } from '../navigation/shell-top-inset.js'
import { PLUGIN_HEADER_PREFIX } from '../shell/shell-header-store.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import type { ShellActionDecl } from '../shell/shell-frame-types.js'
import { kitIconFor, type KitHeaderAction } from './kit-shell.js'
import { splitToolbarActions } from './kit-toolbar-model.js'

export interface KitToolbarProps {
  readonly title?: string
  /** A quieter line under the title. */
  readonly subtitle?: string
  /** Back within the app; absent = no Back (a section root). */
  readonly onBack?: () => void
  /** Declared order, fitted to the width. An action with `overflow: true` (API 4) switches to the two-visible rule: `plus` last of them, the rest behind `⋯`. */
  readonly actions?: readonly KitHeaderAction[]
  /** Host API 6: the app's own logo (an `<Image>`, a `<SvgXml>`, an `<Icon>`), drawn between Back and the title. Keep it about 24-28 pt square. */
  readonly logo?: React.ReactNode
}

export function ScreenToolbar({ title, subtitle, onBack, actions, logo }: KitToolbarProps): React.JSX.Element | null {
  const { visible, overflow } = useMemo(() => {
    const decl = (a: KitHeaderAction): ShellActionDecl => ({
      id: a.id,
      icon: kitIconFor(a.icon),
      label: a.label,
      onPress: a.onPress,
      ...(a.badge === true ? { badge: true } : {}),
    })
    const list = actions ?? []
    // The old path (declared order, fitted to the width by the base toolbar) stays for every app that
    // marks no action `overflow` — hostApi 1-3 apps and API 4 apps alike.
    if (!list.some((a) => a.overflow === true)) return { visible: list.map(decl), overflow: undefined }
    const split = splitToolbarActions(list)
    return { visible: split.visible.map(decl), overflow: split.overflow.map(decl) }
  }, [actions])
  const barDrawn = useContext(TopInsetSpentContext)
  // The bar's Back is the plugin's handler; none declared = no Back (a section root).
  const spec = useMemo(
    () => ({
      back: onBack ?? ('none' as const),
      ...(title !== undefined ? { title } : {}),
      ...(subtitle !== undefined ? { subtitle } : {}),
      ...(logo !== undefined ? { logo } : {}),
      actions: visible,
      ...(overflow !== undefined ? { overflowActions: overflow } : {}),
    }),
    [title, subtitle, onBack, logo, visible, overflow],
  )
  useShellHeader(spec, barDrawn, PLUGIN_HEADER_PREFIX)
  if (barDrawn) return null
  return <Toolbar title={title} subtitle={subtitle} onBack={onBack} actions={visible} overflowActions={overflow} logo={logo} />
}
