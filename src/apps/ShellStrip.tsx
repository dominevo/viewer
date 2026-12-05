/**
 * ShellStrip — the shell bar over a web app (and over a plugin app), at every width and on every
 * platform: [avatar] [back] app name · [reload]. It IS the shell bar (`ShellBar`, planning#956):
 * the same height, colours and buttons as the Viewer's own top bar. The avatar is there only where
 * no rail carries it. A framed web page has no toolbar of its own, so Back stays here for it: it
 * goes back inside the app while the frame really moves back, and at the app's root returns to
 * the previous screen, or to the Cameras tab when there is none. A plugin app draws its own
 * toolbar with its Back, so it passes `back={false}`.
 */
import React, { useMemo } from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { RotateCw } from '../lib/icons.js'
import { backOrCameras } from '../navigation/back-or-cameras.js'
import { BAR_BACK_STYLE, ShellBar } from '../shell/ShellBar.js'
import { ShellBackButton } from '../shell/ShellBackButton.js'
import type { ShellActionDecl } from '../shell/shell-frame-types.js'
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
}

export function ShellStrip({ title, railShown, back = true, onReload }: ShellStripProps): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const onBack = (): void => {
    void frameController.back().then((moved) => {
      if (!moved) backOrCameras(router)
    })
  }
  const actions = useMemo<readonly ShellActionDecl[]>(
    () =>
      onReload === undefined
        ? []
        : [{ id: 'reload', icon: RotateCw, label: t('v2.apps.reload'), onPress: onReload, testID: 'app-strip-reload' }],
    [onReload, t],
  )
  return (
    <ShellBar
      testID="shell-strip"
      railShown={railShown}
      leading={
        <>
          {stripHasAvatar({ railShown }) ? <ShellAvatarButton kind="full" /> : null}
          {back ? <ShellBackButton testID="app-strip-back" onPress={onBack} style={BAR_BACK_STYLE} /> : null}
        </>
      }
      appName={title}
      actions={actions}
    />
  )
}
