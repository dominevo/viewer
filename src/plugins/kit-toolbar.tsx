/**
 * kit-toolbar — `ScreenToolbar` as the viewer kit hands it to a plugin app (planning#956). It is
 * the SAME component the Viewer's native screens draw (`components/ui/ScreenToolbar`); the only
 * difference is that a plugin names an action's icon by a string (`KitIconName`) because it cannot
 * import the viewer's icon set. The shell bar above a plugin app is constant and shows the app's
 * name: a plugin app puts its section title, Back and actions HERE, at the top of its content.
 */
import React, { useMemo } from 'react'

import { ScreenToolbar as Toolbar } from '../components/ui/ScreenToolbar.js'
import type { ShellActionDecl } from '../shell/shell-frame-types.js'
import { kitIconFor, type KitHeaderAction } from './kit-shell.js'
import { splitToolbarActions } from './kit-toolbar-model.js'

export interface KitToolbarProps {
  readonly title?: string
  /** A quieter line under the title. */
  readonly subtitle?: string
  /** Back within the app; absent = no Back (a section root). */
  readonly onBack?: () => void
  /** At most two are drawn (the `plus` create action last of them); the rest sit behind `⋯` (API 4). */
  readonly actions?: readonly KitHeaderAction[]
}

export function ScreenToolbar({ title, subtitle, onBack, actions }: KitToolbarProps): React.JSX.Element {
  const { visible, overflow } = useMemo(() => {
    const decl = (a: KitHeaderAction): ShellActionDecl => ({
      id: a.id,
      icon: kitIconFor(a.icon),
      label: a.label,
      onPress: a.onPress,
      ...(a.badge === true ? { badge: true } : {}),
    })
    const split = splitToolbarActions(actions ?? [])
    return { visible: split.visible.map(decl), overflow: split.overflow.map(decl) }
  }, [actions])
  return <Toolbar title={title} subtitle={subtitle} onBack={onBack} actions={visible} overflowActions={overflow} />
}
