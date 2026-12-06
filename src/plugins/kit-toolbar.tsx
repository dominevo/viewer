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
  /** Declared order, fitted to the width. An action with `overflow: true` (API 4) switches to the two-visible rule: `plus` last of them, the rest behind `⋯`. */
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
    const list = actions ?? []
    // The old path (declared order, fitted to the width by the base toolbar) stays for every app that
    // marks no action `overflow` — hostApi 1-3 apps and API 4 apps alike.
    if (!list.some((a) => a.overflow === true)) return { visible: list.map(decl), overflow: undefined }
    const split = splitToolbarActions(list)
    return { visible: split.visible.map(decl), overflow: split.overflow.map(decl) }
  }, [actions])
  return <Toolbar title={title} subtitle={subtitle} onBack={onBack} actions={visible} overflowActions={overflow} />
}
