import type { NativeEmbedMode } from './use-native-embed-source.js'

export function useNativeEmbedSource(
  _serverUrl: string | null,
  _mode: NativeEmbedMode,
): {
  readonly source: null
  readonly readAccessUri: null
  readonly isHubCopy: false
  readonly reportLoadFailure: () => void
  readonly reportEmbedAlive: () => void
} {
  return {
    source: null,
    readAccessUri: null,
    isHubCopy: false,
    reportLoadFailure: () => undefined,
    reportEmbedAlive: () => undefined,
  }
}
