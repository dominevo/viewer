/**
 * The model behind the desktop app view: a placeholder the viewer lays out and a shell-owned view
 * that is moved over it. Pure logic and one small session object, so the component stays a thin
 * wrapper and the rules (what the view shows per state, which shell events are ours, when it closes)
 * are specified without a renderer.
 */
import {
  isPreparedReady,
  parseAppViewState,
  parseBoundsAnswer,
  parseOpenAppViewResult,
  type ShellAppViewApi,
  type ShellAppViewBounds,
  type ShellAppViewRefusal,
  type ShellOpenAppViewRequest,
} from '../auth/desktop-shell.js'

export type AppViewPhase =
  | { readonly phase: 'opening' }
  | { readonly phase: 'loading' }
  | { readonly phase: 'loaded' }
  | { readonly phase: 'failed'; readonly messageKey: string }

export const OPENING: AppViewPhase = { phase: 'opening' }

const FAILED_KEY = 'v2.apps.desktopView.failed'
const CLOSED_KEY = 'v2.apps.desktopView.closed'

/** The locale key that explains a refusal. */
export function refusalMessageKey(reason: ShellAppViewRefusal): string {
  switch (reason) {
    case 'origin-not-prepared':
      return 'v2.apps.desktopView.refused.originNotPrepared'
    case 'view-limit':
      return 'v2.apps.desktopView.refused.viewLimit'
    case 'no-window':
      return 'v2.apps.desktopView.refused.noWindow'
    case 'invalid-request':
    case 'handoff-outside-origin':
    case 'invalid-bounds':
    case 'unknown-view':
    case 'unknown':
      return 'v2.apps.desktopView.refused.generic'
  }
}

/** Window-relative measurement to the shell's bounds; null while the placeholder has no area (nothing to frame yet). */
export function boundsFromMeasure(x: number, y: number, width: number, height: number): ShellAppViewBounds | null {
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

export function sameBounds(a: ShellAppViewBounds | null, b: ShellAppViewBounds): boolean {
  return a !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

/** What the shell's state means for the placeholder. */
export function phaseForState(kind: 'loaded' | 'failed' | 'closed'): AppViewPhase {
  switch (kind) {
    case 'loaded':
      return { phase: 'loaded' }
    case 'failed':
      return { phase: 'failed', messageKey: FAILED_KEY }
    case 'closed':
      return { phase: 'failed', messageKey: CLOSED_KEY }
  }
}

export interface AppViewSession {
  /** Opens the view with the placeholder's current bounds. Once. */
  start(request: ShellOpenAppViewRequest): void
  /** The placeholder moved or resized. Identical bounds are not re-sent. */
  setBounds(bounds: ShellAppViewBounds): void
  /** The placeholder is gone: closes the view (also one still opening) and stops listening. */
  dispose(): void
}

export interface AppViewSessionLog {
  info(message: string, data?: Record<string, unknown>): void
}

export function createAppViewSession(api: ShellAppViewApi, onPhase: (phase: AppViewPhase) => void, log: AppViewSessionLog): AppViewSession {
  let viewId: string | null = null
  let disposed = false
  let started = false
  let sent: ShellAppViewBounds | null = null
  let latest: ShellAppViewBounds | null = null
  // A state may land before `openAppView` resolves with its id: keep it until the id is known.
  const early = new Map<string, ReturnType<typeof parseAppViewState>>()

  const emit = (phase: AppViewPhase): void => {
    if (!disposed) onPhase(phase)
  }
  const closeQuietly = (id: string): void => {
    api.closeAppView(id).catch(() => undefined)
  }
  const apply = (state: ReturnType<typeof parseAppViewState>): void => {
    if (state !== null) emit(phaseForState(state.kind))
  }

  const unsubscribe = api.onAppViewState((id, raw) => {
    if (typeof id !== 'string') return
    const state = parseAppViewState(raw)
    if (viewId === null) {
      early.set(id, state)
      return
    }
    // Another view's state (a second app, a stale view) is not ours.
    if (id !== viewId) return
    apply(state)
  })

  const sendBounds = (id: string, bounds: ShellAppViewBounds): void => {
    sent = bounds
    api.setAppViewBounds(id, bounds).then(
      (answer) => {
        const refusal = parseBoundsAnswer(answer)
        if (refusal !== null) {
          log.info('app view bounds refused', { reason: refusal })
          emit({ phase: 'failed', messageKey: refusalMessageKey(refusal) })
        }
      },
      () => emit({ phase: 'failed', messageKey: FAILED_KEY }),
    )
  }

  const open = async (request: ShellOpenAppViewRequest): Promise<void> => {
    if (api.prepareHub !== undefined) {
      const prepared = await api.prepareHub(request.hubOrigin)
      if (!isPreparedReady(prepared)) {
        emit({ phase: 'failed', messageKey: refusalMessageKey('origin-not-prepared') })
        return
      }
    }
    if (disposed) return
    const bounds = latest ?? request.bounds
    const result = parseOpenAppViewResult(await api.openAppView({ ...request, bounds }))
    if (result.status === 'refused') {
      log.info('app view refused', { reason: result.reason })
      emit({ phase: 'failed', messageKey: refusalMessageKey(result.reason) })
      return
    }
    if (disposed) {
      closeQuietly(result.viewId)
      return
    }
    viewId = result.viewId
    sent = bounds
    emit({ phase: 'loading' })
    const buffered = early.get(result.viewId)
    early.clear()
    if (buffered !== undefined) apply(buffered)
    if (latest !== null && !sameBounds(sent, latest)) sendBounds(result.viewId, latest)
  }

  return {
    start(request) {
      if (started || disposed) return
      started = true
      latest = request.bounds
      open(request).catch((error: unknown) => {
        log.info('app view open threw', { message: error instanceof Error ? error.message : String(error) })
        emit({ phase: 'failed', messageKey: FAILED_KEY })
      })
    },
    setBounds(bounds) {
      if (disposed) return
      latest = bounds
      if (viewId !== null && !sameBounds(sent, bounds)) sendBounds(viewId, bounds)
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (typeof unsubscribe === 'function') unsubscribe()
      if (viewId !== null) closeQuietly(viewId)
    },
  }
}

export interface PlacementDriver {
  /** The placeholder was measured: the first usable rectangle opens the session, later ones move the view. */
  measured(bounds: ShellAppViewBounds): void
  /** The component is gone: closes the session, and a measurement still in flight does nothing. */
  dispose(): void
}

/** The measure-to-session step of the component, kept apart from React so a late measurement can be specified. */
export function createPlacementDriver(
  makeSession: () => AppViewSession,
  request: () => Omit<ShellOpenAppViewRequest, 'bounds'>,
): PlacementDriver {
  let session: AppViewSession | null = null
  let disposed = false
  return {
    measured(bounds) {
      if (disposed) return
      if (session === null) {
        session = makeSession()
        session.start({ ...request(), bounds })
        return
      }
      session.setBounds(bounds)
    },
    dispose() {
      disposed = true
      session?.dispose()
    },
  }
}
