/**
 * ShellStrip — the shell bar over a web app (and over a plugin app), at every width and on every
 * platform: [avatar] [back] app name · [reload]. It IS the shell bar (`ShellBar`, planning#956, #964):
 * the same height, colours and buttons as the Viewer's own top bar. The avatar is there only where
 * no rail carries it. A framed web page has no toolbar of its own, so Back stays here for it: it
 * goes back inside the app while the frame really moves back, and at the app's root returns to
 * the previous screen, or to the Cameras tab when there is none. A plugin app draws its own
 * toolbar through the kit's `ScreenToolbar`, which declares into THIS bar (its title, subtitle,
 * Back and actions replace the app name; one bar, no second row), so it passes `back={false}`.
 */
import React, { useMemo } from 'react'
import { useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { RotateCw } from '../lib/icons.js'
import { backOrCameras } from '../navigation/back-or-cameras.js'
import { inlineActionCount } from '../shell/bar-fit.js'
import { BAR_BACK_STYLE, ShellBar } from '../shell/ShellBar.js'
import { ShellBackButton } from '../shell/ShellBackButton.js'
import type { ShellActionDecl, ShellHeaderSpec } from '../shell/shell-frame-types.js'
import { frameController } from './frame-controller.js'
import { stripHasAvatar } from './shell-model.js'
import { ShellAvatarButton } from './ShellAvatarButton.js'

export interface ShellStripProps {
  readonly title: string
  /** The shell rail is drawn: it carries the avatar, the strip does not. */
  readonly railShown: boolean
  /** Draw the ‹ (a framed web page); a plugin app's own toolbar carries its Back. Default true. */
  readonly back?: boolean
  readonly onReload?: () => void
  /**
   * A plugin app's declared toolbar (the kit's `ScreenToolbar`): its title, actions and subtitle
   * go into THIS bar (planning#964), never a second row. Absent = the bar names the app.
   */
  readonly header?: ShellHeaderSpec | null
  /** The plugin's own Back, shown after the avatar when it declared one. */
  readonly onHeaderBack?: () => void
}

export function ShellStrip({ title, railShown, back = true, onReload, header = null, onHeaderBack }: ShellStripProps): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const onBack = (): void => {
    void frameController.back().then((moved) => {
      if (!moved) backOrCameras(router)
    })
  }
  const { width } = useWindowDimensions()
  const declaredActions = header?.actions
  const declaredOverflow = header?.overflowActions
  const hasLeading = stripHasAvatar({ railShown }) || back || onHeaderBack !== undefined
  // The reload button takes part in the fit like any action: it is last, so it goes behind ⋯ first
  // and the title never loses its room. The plugin's own pre-fitted ⋯ entries stay behind ⋯ too.
  const { inline, moved } = useMemo(() => {
    const all: readonly ShellActionDecl[] = [
      ...(declaredActions ?? []),
      ...(onReload === undefined
        ? []
        : [{ id: 'reload', icon: RotateCw, label: t('v2.apps.reload'), onPress: onReload, testID: 'app-strip-reload' }]),
    ]
    const extra = declaredOverflow ?? []
    const count = inlineActionCount({ width, actions: all.length + (extra.length > 0 ? 1 : 0), hasBack: hasLeading, hasLeft: 0 })
    return { inline: all.slice(0, count), moved: [...all.slice(count), ...extra] }
  }, [declaredActions, declaredOverflow, onReload, t, width, hasLeading])
  return (
    <ShellBar
      testID="shell-strip"
      railShown={railShown}
      leading={
        hasLeading ? (
          <>
            {stripHasAvatar({ railShown }) ? <ShellAvatarButton kind="full" /> : null}
            {back ? <ShellBackButton testID="app-strip-back" onPress={onBack} style={BAR_BACK_STYLE} /> : null}
            {onHeaderBack === undefined ? null : <ShellBackButton testID="toolbar-back" onPress={onHeaderBack} style={BAR_BACK_STYLE} />}
          </>
        ) : null
      }
      title={header?.title ?? title}
      subtitle={header?.subtitle}
      actions={inline}
      overflowActions={moved}
    />
  )
}
