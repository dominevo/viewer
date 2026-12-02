/**
 * media-urls — how the media data plane is reached and authenticated, pure.
 *
 * Headers come ONLY from the thumb-auth bearer: it is null exactly where the
 * surface is authenticated another way (a signed link, no token), and a second
 * fallback to the raw token would attach a credential the rule withheld.
 *
 * A `<video>` element cannot carry headers. The viewer's other video surfaces
 * (clips, artifacts) hand `react-native-video` the same Bearer, which native
 * honours and web silently drops, so on web the hub is reached only through
 * the same-origin session cookie. A web viewer pointed at ANOTHER origin has no
 * credential a video can send: the player says so instead of a silent 401.
 */
export interface MediaUrlInput {
  readonly serverUrl: string | null
  readonly bearer: string | null
}

export interface MediaUrls {
  /** False while the media origin is still being elected: build the PLAY url only once true. */
  readonly settled: boolean
  /** The elected origin failed a media request: fall back to the connected hub and re-elect on the next connection. */
  readonly reportOriginFailure: () => void
  /** The hub the data plane lives on. */
  readonly serverUrl: string | null
  /** Absolute URL of a hub-relative path; `null` when there is no hub address yet. */
  readonly resolve: (path: string | null) => string | null
  /** `Authorization` for the data plane, or `undefined` when the surface is authenticated another way. */
  readonly headers: Record<string, string> | undefined
}

export function buildMediaUrls(
  input: MediaUrlInput,
  absolute: (serverUrl: string | null, path: string) => string | null,
  extra: { readonly settled: boolean; readonly reportOriginFailure: () => void } = { settled: true, reportOriginFailure: () => undefined },
): MediaUrls {
  return {
    settled: extra.settled,
    reportOriginFailure: extra.reportOriginFailure,
    serverUrl: input.serverUrl,
    resolve: (path) => (path === null ? null : absolute(input.serverUrl, path)),
    headers: input.bearer !== null ? { Authorization: `Bearer ${input.bearer}` } : undefined,
  }
}

export interface VideoSupportInput {
  /** `Platform.OS`. */
  readonly platform: string
  readonly serverUrl: string | null
  /** `window.location.origin`, or null off-browser. */
  readonly pageOrigin: string | null
}

/** False for a web page that is not on the hub's origin: its `<video>` has no way to authenticate. */
export function videoPlaybackSupported(input: VideoSupportInput): boolean {
  if (input.platform !== 'web') return true
  if (input.serverUrl === null || input.pageOrigin === null) return true
  try {
    return new URL(input.serverUrl).origin === input.pageOrigin
  } catch {
    return false
  }
}
