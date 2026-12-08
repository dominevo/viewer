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
