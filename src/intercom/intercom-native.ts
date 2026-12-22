/**
 * intercom-native — the one door from the Intercom screen to the walkie module of `dominevo-push-kit`.
 *
 * The module is loaded lazily and is absent on web, Android and a binary built before it: every function then
 * answers "not supported" and never throws. The screen talks to this port, so a spec can supply a fake.
 */
import type { WalkieEventBody, WalkieEventName, WalkieTargetItem, WalkieTargetRef } from 'dominevo-push-kit'

export interface IntercomPort {
  readonly moduleAvailable: boolean
  isEnabled(): Promise<boolean>
  targets(): Promise<readonly WalkieTargetItem[] | null>
  start(target: WalkieTargetRef): Promise<boolean>
  stop(): Promise<void>
  setDoNotDisturb(enabled: boolean): Promise<void>
  isDoNotDisturb(): Promise<boolean>
  onEvent(event: WalkieEventName, listener: (body: WalkieEventBody) => void): () => void
  /** The walkie phase name now; null when the binary cannot say (no module, or one without the getter). */
  currentPhase(): string | null
}

type Kit = typeof import('dominevo-push-kit')

export function createIntercomPort(kit: Kit): IntercomPort {
  return {
    moduleAvailable: kit.isWalkieAvailable,
    isEnabled: () => kit.isWalkieEnabled(),
    targets: () => kit.walkieTargets(),
    start: (target) => kit.startWalkieTalk(target),
    stop: () => kit.stopWalkieTalk(),
    setDoNotDisturb: (enabled) => kit.setWalkieDoNotDisturb(enabled),
    isDoNotDisturb: () => kit.isWalkieDoNotDisturb(),
    onEvent: (event, listener) => kit.onWalkieEvent(event, listener),
    currentPhase: () => kit.currentWalkiePhase(),
  }
}

/** A port that does nothing: what a platform without the module gets. */
export const UNSUPPORTED_PORT: IntercomPort = {
  moduleAvailable: false,
  isEnabled: () => Promise.resolve(false),
  targets: () => Promise.resolve(null),
  start: () => Promise.resolve(false),
  stop: () => Promise.resolve(),
  setDoNotDisturb: () => Promise.resolve(),
  isDoNotDisturb: () => Promise.resolve(false),
  onEvent: () => () => undefined,
  currentPhase: () => null,
}

/**
 * This phone's personal device id at the bound hub, from its push registration (the same record the walkie join
 * reads in `configureWalkieIdentity`); null when it has none; undefined (not known yet) while no hub is bound, so a
 * phone still binding is never told it is not set up. Throws when the read itself fails.
 */
export async function readPersonalDeviceId(): Promise<number | null | undefined> {
  const runtime = await import('../notifications/registration/runtime.js')
  if (runtime.boundHubKey() === null) return undefined
  return runtime.personalDeviceIdAtHub(null)
}

/** The port of this binary; the unsupported one when the kit cannot be loaded at all. */
export async function loadIntercomPort(): Promise<IntercomPort> {
  try {
    return createIntercomPort(await import('dominevo-push-kit'))
  } catch {
    return UNSUPPORTED_PORT
  }
}
