/**
 * viewer-kit — `@dominevo/viewer-kit` v1, the viewer's own pieces a plugin bundle may use. Every
 * export wraps existing viewer code; the contract (names and signatures) is `docs/plugin-host-api.md`.
 * A change here that is not backwards compatible raises `HOST_API`.
 */
import { useCallback, useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { useMutation, useQuery, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { CatalogIcon } from '../components/CatalogIcon.js'
import { appIconFor } from '../apps/app-icons.js'
import { EmptyState as ViewerEmptyState } from '../components/ui/EmptyState.js'
import { MenuRow as ViewerMenuRow } from '../components/ui/MenuRow.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrowUntyped, capQueryUntyped, isCapClient } from '../data/cap-query.js'
import { shouldAttachSnapshotBearer } from '../data/snapshot-image-auth.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { hapticAction, hapticDetent, hapticResult, hapticTap } from '../lib/haptics.js'
import { log } from '../lib/logger.js'
import { registerHostBack } from './host-back.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, type ColorTokens, type ThemeMode } from '../theme/tokens.js'
import React from 'react'

export { PickerSheet } from '../components/ui/PickerSheet.js'
export { SheetHeader } from '../components/ui/SheetHeader.js'
export { SheetModal } from '../components/ui/SheetModal.js'
export { SkeletonBox } from '../components/ui/SkeletonBox.js'
export { useConfirm } from '../components/ui/confirm.js'
export { ScreenHeader } from '../components/ScreenHeader.js'

export interface KitTheme {
  readonly mode: ThemeMode
  readonly colors: ColorTokens
  readonly spacing: typeof SPACING
  readonly radius: typeof RADIUS
  readonly typography: typeof TYPOGRAPHY
}

export function useKitTheme(): KitTheme {
  const { mode, colors } = useTheme()
  return { mode, colors, spacing: SPACING, radius: RADIUS, typography: TYPOGRAPHY }
}

export interface CapQueryOpts {
  readonly enabled?: boolean
  readonly staleTimeMs?: number
  readonly refetchIntervalMs?: number
}

/** A cap read over the hub client. Data is `null` when the hub has no such cap/method; a failed call is the query's error. */
export function useCapQuery(cap: string, method: string, input?: object, opts?: CapQueryOpts): UseQueryResult<unknown> {
  const { controller, state } = useConnection()
  return useQuery<unknown>({
    queryKey: ['plugin', 'cap', cap, method, input ?? null],
    enabled: state === 'connected' && opts?.enabled !== false,
    ...(opts?.staleTimeMs !== undefined ? { staleTime: opts.staleTimeMs } : {}),
    ...(opts?.refetchIntervalMs !== undefined ? { refetchInterval: opts.refetchIntervalMs } : {}),
    queryFn: async () => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      // untyped: cap, method and input are plain runtime strings (a plugin / addon-declared call) — there is no literal to check.
      return capQueryUntyped(client, cap, method, input, { rethrow: true })
    },
  })
}

/** A cap write; rejects with the hub's message. */
export function useCapMutation(cap: string, method: string): UseMutationResult<unknown, Error, Record<string, unknown>> {
  const { controller } = useConnection()
  return useMutation<unknown, Error, Record<string, unknown>>({
    mutationFn: async (input) => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      // untyped: cap, method and input are plain runtime strings (a plugin / addon-declared call) — there is no literal to check.
      return capMutateOrThrowUntyped(client, cap, method, input)
    },
  })
}

/** `(path) => absolute URL` on the connected hub; an absolute URL passes through. */
export function useHubUrl(): (path: string) => string {
  const { serverUrl } = useThumbAuth()
  return useCallback(
    (path: string): string => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(path) || serverUrl === null) return path
      return `${serverUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
    },
    [serverUrl],
  )
}

/** `(url) => headers` for an Image / Video source: the hub credential the platform needs for that URL, else `undefined`. */
export function useAuthHeaders(): (url: string) => Record<string, string> | undefined {
  const { token } = useServer()
  return useCallback(
    (url: string) => (token !== null && shouldAttachSnapshotBearer({ platform: Platform.OS, uri: url, token }) ? { Authorization: `Bearer ${token}` } : undefined),
    [token],
  )
}

export interface IconProps {
  /** A key of the icon catalog (lucide names, e.g. `film`). An unknown name draws nothing. */
  readonly name: string
  readonly size?: number
  /** Defaults to the theme's foreground. */
  readonly color?: string
}

export function Icon({ name, size = 18, color }: IconProps): React.JSX.Element {
  const { colors } = useTheme()
  return React.createElement(CatalogIcon, { iconKey: name, size, color: color ?? colors.foreground })
}

export const haptics = { tap: hapticTap, action: hapticAction, detent: hapticDetent, result: hapticResult } as const

export interface KitEmptyStateProps {
  readonly title: string
  readonly body?: string
  /** An app glyph name (`film`, `camera`, …); absent = the tray. */
  readonly icon?: string
  readonly action?: { readonly label: string; readonly onPress: () => void }
  readonly tone?: 'neutral' | 'danger'
}

export function EmptyState({ icon, ...rest }: KitEmptyStateProps): React.JSX.Element {
  return React.createElement(ViewerEmptyState, { ...rest, ...(icon !== undefined ? { icon: appIconFor(icon) } : {}) })
}

export interface KitMenuRowProps {
  readonly label: string
  readonly onPress: () => void
  /** An app glyph name. */
  readonly icon?: string
  readonly destructive?: boolean
  readonly selected?: boolean
  readonly disabled?: boolean
}

export function MenuRow({ icon, ...rest }: KitMenuRowProps): React.JSX.Element {
  return React.createElement(ViewerMenuRow, { ...rest, ...(icon !== undefined ? { icon: appIconFor(icon) } : {}) })
}

/** `(key, fallback) => string`: the viewer's catalog first, the plugin's own text when the key is unknown. */
export function useT(): (key: string, fallback: string) => string {
  const { t } = useTranslation()
  return useCallback((key: string, fallback: string): string => t(key, { defaultValue: fallback }), [t])
}

export const logger = log

/**
 * Answer the shell strip's Back while this component is mounted. Return `true` when the plugin went
 * back inside itself, `false` to let the strip leave the app. Optional: a plugin without it always leaves.
 */
export function useHostBack(handler: () => boolean): void {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => registerHostBack(() => latest.current()), [])
}
