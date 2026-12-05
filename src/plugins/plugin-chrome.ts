/**
 * plugin-chrome — which shell chrome a plugin app wears, as pure rules plus the one hook that feeds
 * them (planning#956). The shell's bar is constant: a plugin app always wears the strip (the shell
 * bar with the app's name) and draws its own section toolbar in its content (`ScreenToolbar`, from
 * the kit). The one exception is a plugin that asks for the whole window as a USER action
 * (`useKitShellImmersive`: a player's fullscreen), which draws no bar. The frame, the app host and
 * the plugin frame all ask THIS, so none of them can disagree about who draws the top edge.
 */
import { useAppStore } from '../apps/app-store.js'

/** Immersive owners a plugin claims carry this prefix: a Viewer screen under the plugin never counts as its claim. */
export const PLUGIN_IMMERSIVE_PREFIX = 'plugin:'

export type PluginChrome = { readonly kind: 'strip' } | { readonly kind: 'none' }

export function hasPluginImmersive(immersiveOwners: readonly string[]): boolean {
  return immersiveOwners.some((o) => o.startsWith(PLUGIN_IMMERSIVE_PREFIX))
}

export function pluginChrome(input: { readonly immersive: boolean }): PluginChrome {
  return input.immersive ? { kind: 'none' } : { kind: 'strip' }
}

/** Does the chrome spend the top safe-area inset (so the plugin must not pad the top again)? */
export function chromeSpendsTopInset(chrome: PluginChrome): boolean {
  return chrome.kind === 'strip'
}

export function usePluginChrome(): PluginChrome {
  const immersive = useAppStore((s) => hasPluginImmersive(s.immersiveOwners))
  return pluginChrome({ immersive })
}
