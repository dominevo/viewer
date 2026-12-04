/**
 * kit-shell — the shell-bar side of `@dominevo/viewer-kit` v2: a plugin screen declares the top
 * bar, asks for the whole window, and reads the inset it must still spend. Same semantics as the
 * viewer's own `useShellHeader` / `useShellImmersive` (focus-guarded: the claim is released when
 * the plugin screen blurs or unmounts); the plugin frame draws what is claimed (`plugin-chrome.ts`).
 */
import { useId, useLayoutEffect, useMemo } from 'react'
import { useIsFocused } from 'expo-router'

import { appIconFor } from '../apps/app-icons.js'
import { useAppStore } from '../apps/app-store.js'
import { useScreenTopInset } from '../navigation/shell-top-inset.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import type { ShellActionDecl, ShellHeaderSpec } from '../shell/shell-frame-types.js'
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
}

export interface KitHeaderSpec {
  readonly title?: string
  readonly subtitle?: string
  readonly actions?: readonly KitHeaderAction[]
  /** A transparent bar floating over the content (hero pages). */
  readonly overlay?: boolean
  /** `root` = avatar + title + actions (section roots); `inner` = ‹ + title + actions. Default `inner`. */
  readonly form?: 'root' | 'inner'
}

/** The kit's spec as the shell's: icons resolved, `form` always set (it is what marks a plugin's claim). */
export function toShellSpec(spec: KitHeaderSpec): ShellHeaderSpec {
  const actions: readonly ShellActionDecl[] | undefined = spec.actions?.map((a) => ({
    id: a.id,
    icon: kitIconFor(a.icon),
    label: a.label,
    onPress: a.onPress,
    ...(a.badge === true ? { badge: true } : {}),
  }))
  return {
    form: spec.form ?? 'inner',
    ...(spec.title !== undefined ? { title: spec.title } : {}),
    ...(spec.subtitle !== undefined ? { subtitle: spec.subtitle } : {}),
    ...(spec.overlay === true ? { overlay: true } : {}),
    ...(actions !== undefined ? { actions } : {}),
  }
}

/** Declare the shell top bar for this plugin screen while it is focused; `null` releases it. */
export function useKitShellHeader(spec: KitHeaderSpec | null): void {
  // Keyed on the spec's fields, so a plugin that builds its spec inline each render is one claim.
  const present = spec !== null
  const title = spec?.title
  const subtitle = spec?.subtitle
  const overlay = spec?.overlay
  const form = spec?.form
  const actions = spec?.actions
  const shellSpec = useMemo(
    () => toShellSpec({ ...(title !== undefined ? { title } : {}), ...(subtitle !== undefined ? { subtitle } : {}), ...(overlay !== undefined ? { overlay } : {}), ...(form !== undefined ? { form } : {}), ...(actions !== undefined ? { actions } : {}) }),
    [title, subtitle, overlay, form, actions],
  )
  useShellHeader(shellSpec, present)
}

/** No shell bars / rail while `on` (a player, a full-bleed page). Focus-guarded like the header. */
export function useKitShellImmersive(on: boolean): void {
  const id = useId()
  const focused = useIsFocused()
  const claim = useAppStore((s) => s.claimImmersive)
  const release = useAppStore((s) => s.releaseImmersive)
  useLayoutEffect(() => {
    if (!on || !focused) return undefined
    const owner = `${PLUGIN_IMMERSIVE_PREFIX}${id}`
    claim(owner)
    return () => release(owner)
  }, [on, focused, id, claim, release])
}

/** The top inset the page must still spend itself: 0 while a bar spent it, the real inset under an overlay or immersive. */
export function useKitShellTopInset(): number {
  return useScreenTopInset()
}
