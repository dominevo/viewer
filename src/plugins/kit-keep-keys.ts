/**
 * `useKitKeepKeys` — a surface keeps key combinations the desktop window's menu would otherwise take
 * (host API 28, planning#1522): a terminal needs Ctrl+R and Ctrl+W, which reload and close the window
 * on Windows and Linux.
 *
 * Keys are kept only while the caller is mounted, says it is active, its frame is the app on screen
 * and the application is in the foreground. Anything else releases them: an app that is not on
 * screen holds nothing. Outside a desktop shell with bridge API 4 the hook does nothing and says so.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { DesktopViewerBridge } from '@dominevo/types'

import { findDesktopBridge } from '../auth/desktop-signin.js'
import { useKitFrameActive } from './kit-frame.js'
import { createKeepKeysRegistry, keepableKeys, keyHolder, type KeepKeysRegistry, type KitKeepableKey } from './kit-keep-keys-model.js'

export interface KitKeptKeys {
  /** The shell can keep keys for an app: a desktop shell with bridge API 4. `false` on a phone, in a browser and in an older shell. */
  readonly supported: boolean
  /** The caller's keys the shell holds now. Empty until the shell answers, while not active, and where it accepts none (macOS). */
  readonly held: readonly KitKeepableKey[]
}

const NONE: readonly KitKeepableKey[] = []

let shell: { readonly bridge: DesktopViewerBridge | null; readonly registry: KeepKeysRegistry } | null = null
let listening = false

function hostWindow(): Window | undefined {
  return typeof window === 'undefined' ? undefined : window
}

/** The focus of the whole page, a frame inside it included; unknown reads as focused. */
function pageHasKeyboard(): boolean {
  return typeof document === 'undefined' || typeof document.hasFocus !== 'function' || document.hasFocus()
}

/** The page's one registry over the shell it runs in. A page has one bridge for its whole life. */
function shellKeepKeys(): KeepKeysRegistry {
  const host = hostWindow()
  const bridge = findDesktopBridge(host)
  if (shell === null || shell.bridge !== bridge) shell = { bridge, registry: createKeepKeysRegistry(keyHolder(bridge)) }
  if (!listening && host !== undefined && typeof host.addEventListener === 'function') {
    listening = true
    // The shell drops the hold when the window loses the keyboard and expects a new declaration when
    // it has it again. A `blur` that only moves the keyboard into a frame of the page is not that.
    host.addEventListener('blur', () => {
      if (!pageHasKeyboard()) shell?.registry.dropped()
    })
    host.addEventListener('focus', () => shell?.registry.redeclare())
  }
  return shell.registry
}

/**
 * Keep `keys` for this surface while `active` is true. `keys` are from `KIT_KEEPABLE_KEYS`; any other
 * value is ignored. Pass `active` from the surface's own focus (a terminal that has the keyboard).
 */
export function useKitKeepKeys(keys: readonly KitKeepableKey[], active: boolean): KitKeptKeys {
  const registry = shellKeepKeys()
  const frameActive = useKitFrameActive()
  // A string, so a new array with the same keys is not a change.
  const wanted = keepableKeys(keys).join(' ')
  const enabled = active === true && frameActive && wanted !== ''
  useEffect(() => {
    if (!enabled) return undefined
    return registry.claim(keepableKeys(wanted.split(' ')))
  }, [registry, enabled, wanted])
  const accepted = useSyncExternalStore(registry.subscribe, registry.held, registry.held)
  const supported = registry.supported
  return useMemo((): KitKeptKeys => {
    const mine = enabled ? accepted.filter((key) => wanted.split(' ').includes(key)) : NONE
    return { supported, held: mine.length === 0 ? NONE : mine }
  }, [supported, enabled, accepted, wanted])
}
