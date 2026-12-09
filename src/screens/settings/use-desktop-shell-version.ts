import { useEffect, useState } from 'react'
import { Platform } from 'react-native'

import { parseAppVersion, shellExtras } from '../../auth/desktop-shell.js'
import { findDesktopBridge } from '../../auth/desktop-signin.js'

/**
 * The desktop shell's own version, or null: not inside the shell, a shell without `appVersion`
 * (bridge API below 3), a rejected call, or an empty answer. Never a placeholder.
 */
export function useDesktopShellVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined
    const bridge = findDesktopBridge(typeof window === 'undefined' ? undefined : window)
    const read = bridge === null ? undefined : shellExtras(bridge).appVersion
    if (read === undefined) return undefined
    let alive = true
    read().then(
      (raw) => {
        if (alive) setVersion(parseAppVersion(raw))
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])
  return version
}
