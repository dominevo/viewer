/**
 * kit-shell — the shell side of `@dominevo/viewer-kit`: a plugin screen asks for the whole window
 * (a user's fullscreen) and reads the inset it must still spend. There is one shell bar
 * over a plugin (planning#964): its section title, Back and actions are the kit's `ScreenToolbar`
 * (`kit-toolbar.tsx`), which declares into that bar; `useKitShellHeader` stays as a deprecated bridge. The immersive claim is focus-guarded: released when
 * the plugin screen blurs or unmounts.
 */
import { useCallback, useId, useLayoutEffect, useMemo } from 'react'
import { useIsFocused } from 'expo-router'

import { appIconFor } from '../apps/app-icons.js'
import { useAppStore } from '../apps/app-store.js'
import { useScreenTopInset } from '../navigation/shell-top-inset.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import { PLUGIN_HEADER_PREFIX } from '../shell/shell-header-store.js'
import type { ShellActionDecl } from '../shell/shell-frame-types.js'
import {
  MoreHorizontal,
  Search,
  Settings,
  Filter,
  RefreshCw,
  Heart,
  Star,
  Plus,
  Pencil,
  Share2,
  Download,
  Trash2,
  Info,
  Check,
  X,
  type LucideIcon,
} from '../lib/icons.js'
import { PLUGIN_IMMERSIVE_PREFIX } from './plugin-chrome.js'
import { runHostBack } from './host-back.js'
import { useFrameVisible } from './kit-frame.js'

/** A header icon by name: the glyphs a bar action needs, then the app glyph set (`appIconFor`). */
export type KitIconName = string

const HEADER_ICONS: Readonly<Record<string, LucideIcon>> = {
  search: Search,
  settings: Settings,
  filter: Filter,
  refresh: RefreshCw,
  heart: Heart,
  star: Star,
  plus: Plus,
  pencil: Pencil,
  share: Share2,
  download: Download,
  trash: Trash2,
  info: Info,
  check: Check,
  close: X,
  more: MoreHorizontal,
  'more-horizontal': MoreHorizontal,
}

export function kitIconFor(icon: KitIconName | LucideIcon): LucideIcon {
  if (typeof icon !== 'string') return icon
  return HEADER_ICONS[icon.trim().toLowerCase()] ?? appIconFor(icon)
}

export interface KitHeaderAction {
  readonly id: string
  readonly icon: KitIconName | LucideIcon
  readonly label: string
  readonly onPress: () => void
  readonly badge?: boolean
  /** Host API 4: always behind the toolbar's `⋯`, whatever the room. */
  readonly overflow?: boolean
}

export interface KitHeaderSpec {
  readonly title?: string
  readonly subtitle?: string
  readonly actions?: readonly KitHeaderAction[]
}

/**
 * @deprecated Use the kit's `ScreenToolbar` (planning#956). Kept so a plugin published before the
 * constant shell bar keeps working: what it declares goes into the one shell bar, with Back where
 * the shell knows one. Same spec as before, minus
 * `overlay` / `form`, which no longer change anything.
 */
export function useKitShellHeader(spec: (KitHeaderSpec & { readonly overlay?: boolean; readonly form?: 'root' | 'inner' }) | null): void {
  const present = spec !== null
  const title = spec?.title
  const subtitle = spec?.subtitle
  const actions = spec?.actions
  const inner = spec?.form !== 'root'
  // Back inside a plugin app: the app's own navigation first, then out to the Viewer (as the old inner bar did).
  const leaveBack = useCallback((): void => {
    if (!runHostBack()) useAppStore.getState().open({ appId: null })
  }, [])
  const shellSpec = useMemo(() => {
    const resolved: readonly ShellActionDecl[] | undefined = actions?.map((a) => ({
      id: a.id,
      icon: kitIconFor(a.icon),
      label: a.label,
      onPress: a.onPress,
      ...(a.badge === true ? { badge: true } : {}),
    }))
    return {
      ...(inner ? { back: leaveBack } : {}),
      ...(title !== undefined ? { title } : {}),
      ...(subtitle !== undefined ? { subtitle } : {}),
      ...(resolved !== undefined ? { actions: resolved } : {}),
    }
  }, [title, subtitle, actions, inner, leaveBack])
  const frameVisible = useFrameVisible()
  useShellHeader(shellSpec, present && frameVisible, PLUGIN_HEADER_PREFIX)
}

/** No shell bars / rail while `on` (a player, a full-bleed page). Focus-guarded like the header. */
export function useKitShellImmersive(on: boolean): void {
  const id = useId()
  const focused = useIsFocused()
  const claim = useAppStore((s) => s.claimImmersive)
  const release = useAppStore((s) => s.releaseImmersive)
  const frameVisible = useFrameVisible()
  useLayoutEffect(() => {
    if (!on || !focused || !frameVisible) return undefined
    const owner = `${PLUGIN_IMMERSIVE_PREFIX}${id}`
    claim(owner)
    return () => release(owner)
  }, [on, focused, frameVisible, id, claim, release])
}

/** The top inset the page must still spend itself: 0 while a bar spent it, the real inset under an overlay or immersive. */
export function useKitShellTopInset(): number {
  return useScreenTopInset()
}
