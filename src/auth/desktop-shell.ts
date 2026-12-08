/**
 * What the desktop shell offers BEYOND sign-in (bridge API 3): the installed version,
 * the updater's status and a certificate reset.
 *
 * The viewer bundle can run inside an older shell, and the installed `@dominevo/types`
 * may predate these methods, so they are mirrored here as a documented type boundary:
 * the shapes below follow the shell's `viewer-bridge` contract, every method is
 * feature-detected, and every payload that crosses the bridge is narrowed, never cast.
 */

export type ShellUpdateStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'checking' }
  | { readonly state: 'downloading'; readonly percent: number }
  | { readonly state: 'ready'; readonly version: string }
  | { readonly state: 'error'; readonly reason: string }

export type ShellInstallResult =
  | { readonly status: 'installing' }
  | { readonly status: 'no-update' }
  | { readonly status: 'refused-not-staged' }
  | { readonly status: 'failed'; readonly message: string }

export type ShellForgetResult =
  | { readonly status: 'forgotten' }
  | { readonly status: 'not-pinned' }
  | { readonly status: 'failed'; readonly reason: string }

/** The bridge methods that exist on THIS shell; an absent one is simply undefined. */
export interface ShellExtras {
  readonly appVersion?: () => Promise<unknown>
  readonly updateStatus?: () => Promise<unknown>
  readonly onUpdateStatus?: (listener: (status: unknown) => void) => unknown
  readonly installUpdate?: () => Promise<unknown>
  readonly forgetHubCertificate?: (origin: string) => Promise<unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Binds a method of the bridge when it is a function; the host object keeps `this`. */
function method<A extends unknown[], R>(bridge: object, name: string): ((...args: A) => R) | undefined {
  const fn: unknown = Reflect.get(bridge, name)
  if (typeof fn !== 'function') return undefined
  // Wire-parse boundary: the callee is the shell's own method; its result is narrowed by the parsers below.
  return (...args: A): R => Reflect.apply(fn, bridge, args)
}

export function shellExtras(bridge: object): ShellExtras {
  const appVersion = method<[], Promise<unknown>>(bridge, 'appVersion')
  const updateStatus = method<[], Promise<unknown>>(bridge, 'updateStatus')
  const onUpdateStatus = method<[(status: unknown) => void], unknown>(bridge, 'onUpdateStatus')
  const installUpdate = method<[], Promise<unknown>>(bridge, 'installUpdate')
  const forgetHubCertificate = method<[string], Promise<unknown>>(bridge, 'forgetHubCertificate')
  return {
    ...(appVersion === undefined ? {} : { appVersion }),
    ...(updateStatus === undefined ? {} : { updateStatus }),
    ...(onUpdateStatus === undefined ? {} : { onUpdateStatus }),
    ...(installUpdate === undefined ? {} : { installUpdate }),
    ...(forgetHubCertificate === undefined ? {} : { forgetHubCertificate }),
  }
}

/** The version to show, or null (older shell, untrusted caller's '', or a non-string). */
export function parseAppVersion(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

export function parseUpdateStatus(value: unknown): ShellUpdateStatus | null {
  if (!isRecord(value)) return null
  switch (value['state']) {
    case 'idle':
      return { state: 'idle' }
    case 'checking':
      return { state: 'checking' }
    case 'downloading': {
      const percent = value['percent']
      return { state: 'downloading', percent: typeof percent === 'number' ? percent : 0 }
    }
    case 'ready': {
      const version = value['version']
      return typeof version === 'string' ? { state: 'ready', version } : null
    }
    case 'error': {
      const reason = value['reason']
      return { state: 'error', reason: typeof reason === 'string' ? reason : '' }
    }
    default:
      return null
  }
}

export function parseInstallResult(value: unknown): ShellInstallResult {
  if (isRecord(value)) {
    switch (value['status']) {
      case 'installing':
        return { status: 'installing' }
      case 'no-update':
        return { status: 'no-update' }
      case 'refused-not-staged':
        return { status: 'refused-not-staged' }
      case 'failed':
        return { status: 'failed', message: typeof value['message'] === 'string' ? value['message'] : '' }
    }
  }
  return { status: 'failed', message: 'unreadable' }
}

export function parseForgetResult(value: unknown): ShellForgetResult {
  if (isRecord(value)) {
    switch (value['status']) {
      case 'forgotten':
        return { status: 'forgotten' }
      case 'not-pinned':
        return { status: 'not-pinned' }
      case 'failed':
        return { status: 'failed', reason: typeof value['reason'] === 'string' ? value['reason'] : '' }
    }
  }
  return { status: 'failed', reason: 'unreadable' }
}

/** The update button shows only for an installable update. */
export function canInstall(status: ShellUpdateStatus | null): boolean {
  return status !== null && status.state === 'ready'
}

/** Locale key of the notice for an install that did not start; null when the app is restarting. */
export function installNoticeKey(result: ShellInstallResult): string | null {
  switch (result.status) {
    case 'installing':
      return null
    case 'no-update':
      return 'v2.login.desktopUpdate.noUpdate'
    case 'refused-not-staged':
      return 'v2.login.desktopUpdate.notStaged'
    case 'failed':
      return 'v2.login.desktopUpdate.failed'
  }
}

/** Whether the update line has anything to show. */
export function hasUpdateLine(version: string | null, extras: ShellExtras, status: ShellUpdateStatus | null): boolean {
  return version !== null || (extras.installUpdate !== undefined && canInstall(status))
}

export interface UpdateWatch {
  readonly stop: () => void
}

/** Reads the status once and follows the shell's pushes; `stop` unsubscribes. Features the shell lacks are skipped. */
export function watchUpdateStatus(extras: ShellExtras, onStatus: (status: ShellUpdateStatus) => void): UpdateWatch {
  let stopped = false
  const accept = (raw: unknown): void => {
    if (stopped) return
    const parsed = parseUpdateStatus(raw)
    if (parsed !== null) onStatus(parsed)
  }
  if (extras.updateStatus !== undefined) {
    extras.updateStatus().then(accept, () => undefined)
  }
  const unsubscribe = extras.onUpdateStatus?.(accept)
  return {
    stop: () => {
      stopped = true
      if (typeof unsubscribe === 'function') unsubscribe()
    },
  }
}

/** Locale key of the notice after a certificate reset; null when it worked and sign-in is retried. */
export function forgetNoticeKey(result: ShellForgetResult): string | null {
  switch (result.status) {
    case 'forgotten':
      return null
    case 'not-pinned':
      return 'v2.login.desktopCert.notPinned'
    case 'failed':
      return 'v2.login.desktopCert.failed'
  }
}

// ---------------------------------------------------------------------------
// App views (bridge API 3): a hub app framed by the shell in a hub-session view.
// Mirrored here for the same reason as the updater shapes above: the installed
// `@dominevo/types` predates them. Every method is feature-detected and every
// answer that crosses the bridge is narrowed, never cast.
// ---------------------------------------------------------------------------

/** A rectangle in the viewer window's content area, device-independent pixels from its top-left. */
export interface ShellAppViewBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** The shell's own wording for why it refused; a reason this viewer does not know maps to `unknown`. */
export type ShellAppViewRefusal =
  | 'invalid-request'
  | 'origin-not-prepared'
  | 'handoff-outside-origin'
  | 'invalid-bounds'
  | 'view-limit'
  | 'no-window'
  | 'unknown-view'
  | 'unknown'

export interface ShellOpenAppViewRequest {
  readonly hubOrigin: string
  /** The hub's one-time sign-in landing on `hubOrigin`; the view signs itself in, the renderer never holds a session. */
  readonly handoffUrl: string
  /** The hub path shown once the handoff landed, or null to stay on the landing. */
  readonly loadAfter: string | null
  readonly bounds: ShellAppViewBounds
}

export type ShellOpenAppViewResult =
  | { readonly status: 'open'; readonly viewId: string }
  | { readonly status: 'refused'; readonly reason: ShellAppViewRefusal }

export interface ShellAppViewState {
  readonly kind: 'loaded' | 'failed' | 'closed'
  readonly reason?: string
}

/** The four view methods, present together or not at all. */
export interface ShellAppViewApi {
  readonly openAppView: (request: ShellOpenAppViewRequest) => Promise<unknown>
  readonly setAppViewBounds: (viewId: string, bounds: ShellAppViewBounds) => Promise<unknown>
  readonly closeAppView: (viewId: string) => Promise<unknown>
  readonly onAppViewState: (listener: (viewId: unknown, state: unknown) => void) => unknown
  /** Makes an origin reachable from the shell's session; the view needs an origin it answered `ready` for. */
  readonly prepareHub?: (url: string) => Promise<unknown>
}

/** The view API of THIS shell, or null when it lacks any of the four methods (bridge API below 3). */
export function appViewApi(bridge: object): ShellAppViewApi | null {
  const openAppView = method<[ShellOpenAppViewRequest], Promise<unknown>>(bridge, 'openAppView')
  const setAppViewBounds = method<[string, ShellAppViewBounds], Promise<unknown>>(bridge, 'setAppViewBounds')
  const closeAppView = method<[string], Promise<unknown>>(bridge, 'closeAppView')
  const onAppViewState = method<[(viewId: unknown, state: unknown) => void], unknown>(bridge, 'onAppViewState')
  if (openAppView === undefined || setAppViewBounds === undefined || closeAppView === undefined || onAppViewState === undefined) return null
  const prepareHub = method<[string], Promise<unknown>>(bridge, 'prepareHub')
  return { openAppView, setAppViewBounds, closeAppView, onAppViewState, ...(prepareHub === undefined ? {} : { prepareHub }) }
}

const KNOWN_REFUSALS: readonly ShellAppViewRefusal[] = [
  'invalid-request',
  'origin-not-prepared',
  'handoff-outside-origin',
  'invalid-bounds',
  'view-limit',
  'no-window',
  'unknown-view',
]

export function parseAppViewRefusal(value: unknown): ShellAppViewRefusal {
  return KNOWN_REFUSALS.find((known) => known === value) ?? 'unknown'
}

export function parseOpenAppViewResult(value: unknown): ShellOpenAppViewResult {
  if (isRecord(value)) {
    if (value['status'] === 'open' && typeof value['viewId'] === 'string' && value['viewId'].length > 0) {
      return { status: 'open', viewId: value['viewId'] }
    }
    if (value['status'] === 'refused') return { status: 'refused', reason: parseAppViewRefusal(value['reason']) }
  }
  return { status: 'refused', reason: 'unknown' }
}

/** `setAppViewBounds` resolves with a refusal reason or null; anything unreadable is a refusal, never a silent pass. */
export function parseBoundsAnswer(value: unknown): ShellAppViewRefusal | null {
  return value === null || value === undefined ? null : parseAppViewRefusal(value)
}

export function parseAppViewState(value: unknown): ShellAppViewState | null {
  if (!isRecord(value)) return null
  const kind = value['kind']
  if (kind !== 'loaded' && kind !== 'failed' && kind !== 'closed') return null
  const reason = value['reason']
  return typeof reason === 'string' ? { kind, reason } : { kind }
}

/** Whether `prepareHub` answered that the origin may be framed. */
export function isPreparedReady(value: unknown): boolean {
  return isRecord(value) && value['status'] === 'ready'
}
