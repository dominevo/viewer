/**
 * plugin-chrome — which shell chrome a plugin app wears, as pure rules plus the one hook that feeds
 * them. A plugin that declares a header through the kit (`useKitShellHeader`) gets the normal top
 * bar (root or inner form, optionally an overlay) INSTEAD of the web strip; one that declares
 * nothing keeps the strip (the spike's behaviour); one that asks for the whole window
 * (`useKitShellImmersive`) gets no bar at all. The frame, the app host and the plugin frame all ask
 * THIS, so none of them can disagree about who draws the top edge.
 */
import { useAppStore } from '../apps/app-store.js'
import { topHeader, useShellHeaderStore, type ShellHeaderOwner } from '../shell/shell-header-store.js'
import type { ShellHeaderSpec } from '../shell/shell-frame-types.js'

/** Immersive owners a plugin claims carry this prefix: a Viewer screen under the plugin never counts as its claim. */
export const PLUGIN_IMMERSIVE_PREFIX = 'plugin:'

export type PluginChrome =
  | { readonly kind: 'strip' }
  | { readonly kind: 'bar'; readonly form: 'root' | 'inner'; readonly overlay: boolean }
  | { readonly kind: 'none' }

/**
 * The header a plugin claimed: the latest owner that carries a `form` (only the kit sets it). A
 * Viewer screen mounted under the plugin's overlay still holds its own claim; it has no `form`.
 */
export function pluginHeaderOf(owners: readonly ShellHeaderOwner[]): ShellHeaderSpec | null {
  const own = owners.filter((o) => o.spec.form !== undefined)
  return topHeader(own)
}

export function hasPluginImmersive(immersiveOwners: readonly string[]): boolean {
  return immersiveOwners.some((o) => o.startsWith(PLUGIN_IMMERSIVE_PREFIX))
}

export function pluginChrome(input: { readonly header: ShellHeaderSpec | null; readonly immersive: boolean }): PluginChrome {
  if (input.immersive) return { kind: 'none' }
  if (input.header === null) return { kind: 'strip' }
  return { kind: 'bar', form: input.header.form ?? 'inner', overlay: input.header.overlay === true }
}

/** Does the chrome spend the top safe-area inset (so the plugin must not pad the top again)? */
export function chromeSpendsTopInset(chrome: PluginChrome): boolean {
  return chrome.kind === 'strip' || (chrome.kind === 'bar' && !chrome.overlay)
}

export function usePluginChrome(): PluginChrome {
  const header = useShellHeaderStore((s) => pluginHeaderOf(s.owners))
  const immersive = useAppStore((s) => hasPluginImmersive(s.immersiveOwners))
  return pluginChrome({ header, immersive })
}
