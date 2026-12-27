/**
 * The person's own "yes" where it is still needed (planning#1317).
 *
 * The phone's permission decides whether the position goes. The one exception is a person who had turned "Position" off
 * in a version that had that switch: nothing is sent until they say yes. They are asked once, with the app open and
 * only while the phone would let the position go; afterwards the row in Settings offers it.
 *
 * One at a time: a tap on the row that ends in the phone's own question brings the app back to the front, which would
 * ask here too.
 */
import { canReadLocation, mapLocationPermission, type LocationPermissionSnapshot } from './permission-state.js'
import { needsPositionAnswer, type PersonalDeviceSettings } from './settings.js'

export interface PositionConsentDeps {
  /** The settings of the hub on screen; null = not known. */
  readonly settings: () => PersonalDeviceSettings | null
  /** Taken before something is waited for: the answer turns false once it is another person's or another hub's turn. */
  readonly sameHolder: () => () => boolean
  readonly snapshot: () => Promise<LocationPermissionSnapshot | null>
  readonly patch: (patch: Partial<PersonalDeviceSettings>) => Promise<unknown>
  /** Line the background delivery up and report where the phone is. */
  readonly start: () => Promise<unknown>
}

/** true = send it, false = not now, null = the question was taken away before it was answered. */
export type AskPerson = () => Promise<boolean | null>

let turns: Promise<unknown> = Promise.resolve()

function inTurn(run: () => Promise<void>): Promise<void> {
  const next = turns.then(run, run)
  turns = next.catch(() => undefined)
  return next
}

async function phoneAllows(deps: PositionConsentDeps): Promise<boolean> {
  return canReadLocation(mapLocationPermission(await deps.snapshot()))
}

function unanswered(deps: PositionConsentDeps): boolean {
  const settings = deps.settings()
  return settings !== null && needsPositionAnswer(settings)
}

export function askAboutPosition(deps: PositionConsentDeps, ask: AskPerson): Promise<void> {
  return inTurn(async () => {
    const stillTheirs = deps.sameHolder()
    if (!unanswered(deps) || !(await phoneAllows(deps))) return
    const answer = await ask()
    if (answer === null || !stillTheirs() || !unanswered(deps)) return
    await deps.patch({ location: answer, locationAsked: true })
    if (answer) await deps.start()
  })
}

/** The person asks for the position to be sent; `request` shows the phone's own question, null where it needs none. */
export function turnPositionOn(deps: PositionConsentDeps, request: (() => Promise<unknown>) | null): Promise<void> {
  return inTurn(async () => {
    const stillTheirs = deps.sameHolder()
    if (request !== null) await request()
    if (!(await phoneAllows(deps)) || !stillTheirs()) return
    if (deps.settings()?.location === false) await deps.patch({ location: true, locationAsked: true })
    await deps.start()
  })
}
