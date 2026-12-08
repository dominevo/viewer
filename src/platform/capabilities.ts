/**
 * What THIS platform can do for the app shell, reported as present or absent.
 *
 * The one place that knows whether the viewer runs inside the desktop shell: the rest of the
 * app asks a capability, never the host. Two capabilities for now.
 *
 * - `appFrame`: the platform can show a hub app that is NOT served from the viewer's own origin
 *   (a native WebView, or the desktop shell's app view). A plain browser cannot: the hub refuses to
 *   be framed by another origin, so it can only frame its own same-origin pages.
 * - `authSession`: the platform can run the hub's sign-in in a window of its own (the desktop shell).
 */
import { Platform } from 'react-native'

import { appViewApi, type ShellAppViewApi } from '../auth/desktop-shell.js'
import { findDesktopBridge } from '../auth/desktop-signin.js'

export type CapabilityState = 'present' | 'absent'

export interface PlatformCapabilities {
  readonly appFrame: CapabilityState
  readonly authSession: CapabilityState
}

export type PlatformOs = 'ios' | 'android' | 'web' | 'windows' | 'macos'

const present = (yes: boolean): CapabilityState => (yes ? 'present' : 'absent')

/** Native: a WebView frames any hub page; the sign-in runs in the app's own flow, not a shell window. */
export function nativeCapabilities(): PlatformCapabilities {
  return { appFrame: 'present', authSession: 'absent' }
}

/** A plain browser: nothing beyond its own tab. */
export function webCapabilities(): PlatformCapabilities {
  return { appFrame: 'absent', authSession: 'absent' }
}

/** The desktop shell: reads what its bridge offers (an older shell without app views frames nothing). */
export function desktopCapabilities(bridge: object): PlatformCapabilities {
  return {
    appFrame: present(appViewApi(bridge) !== null),
    authSession: present(typeof Reflect.get(bridge, 'openAuthSession') === 'function'),
  }
}

function hostWindow(): object | undefined {
  return typeof window === 'undefined' ? undefined : window
}

/** Pure: the capabilities for an OS and, on the web, the shell bridge found on the window (or null). */
export function resolveCapabilities(os: PlatformOs, desktopBridge: object | null): PlatformCapabilities {
  if (os !== 'web') return nativeCapabilities()
  return desktopBridge === null ? webCapabilities() : desktopCapabilities(desktopBridge)
}

export function platformCapabilities(): PlatformCapabilities {
  return resolveCapabilities(Platform.OS, Platform.OS === 'web' ? findDesktopBridge(hostWindow()) : null)
}

/** The desktop shell's app-view methods, or null (not the desktop, or a shell without them). */
export function desktopAppViewApi(): ShellAppViewApi | null {
  if (Platform.OS !== 'web') return null
  const bridge = findDesktopBridge(hostWindow())
  return bridge === null ? null : appViewApi(bridge)
}
