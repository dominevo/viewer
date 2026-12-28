/**
 * command-safety — THE decision whether a command of a device page is sent at once, after a question, or never
 * (planning#1422). The page's one sender (`use-page-commands.ts`) asks it for every control and every link, and the page
 * does not draw what is `never`; a control has no rule of its own.
 *
 * The rules are those of the hub's web card. A garage, a gate and a door are ways in, and so is whatever opens on a vehicle:
 * they stop at once, take no position, and anything else asks. That is the default for such a device, so a control added later asks without being named here.
 * Every other cover, one with no role or a role not known here included, moves at once, as its web card does.
 *
 * A siren is one by its type or its role (many are a plain switch), and it sounds by its own cap, by its switch or for a
 * time: everything asks but what silences it. The rows outside the page ask by the same rule (`use-siren-question.ts`).
 */
import type { DeviceRole, HeroCall } from '@dominevo/types'

export type CommandRule = 'run' | 'ask' | 'never'

const WAYS_IN: ReadonlySet<string> = new Set<`${DeviceRole}`>(['cover-garage', 'cover-gate', 'cover-door'])

/** A garage, a gate, a door, and whatever opens on a vehicle. */
const isWayIn = ({ type, role }: CommandedDevice, cap: string): boolean => (role != null && WAYS_IN.has(role)) || (type === 'vehicle' && cap === 'cover')

export interface CommandedDevice {
  readonly type: string
  readonly role?: string | null
}
/** `args` is left out by a sender that builds its own; a command that says less than it could is asked for. */
export interface CommandedCall extends Pick<HeroCall, 'cap' | 'method'> {
  readonly args?: Readonly<Record<string, unknown>>
}

/** The one command of a feeder that puts food in the bowl. */
export const FEED_ID = 'feeder.feed'
/** The hub offers it exactly while the feeder dispenses. */
export const CANCEL_FEED_ID = 'feeder.cancel'
export const dispensesFood = ({ cap, method }: Pick<CommandedCall, 'cap' | 'method'>): boolean => cap === 'pet-feeder' && method === 'feed'

const isSiren = ({ type, role }: CommandedDevice): boolean => type === 'siren' || role === 'siren'

function silences({ cap, method, args }: CommandedCall): boolean {
  if (cap === 'siren') return method === 'stop'
  if (cap === 'timed-run') return method === 'cancel'
  return cap === 'switch' && method === 'setState' && args?.['on'] === false
}

/** Whether the command could make a siren sound: anything it takes but what silences it. */
export function soundsSiren(device: CommandedDevice, call: CommandedCall): boolean {
  return (isSiren(device) || call.cap === 'siren') && !silences(call)
}

export function commandRule(device: CommandedDevice, call: CommandedCall): CommandRule {
  const { cap, method } = call
  if (soundsSiren(device, call)) return 'ask'
  // Food in the bowl cannot be taken back.
  if (dispensesFood(call)) return 'ask'
  // Ends the robot's task: it cannot be resumed from where it was.
  if (cap === 'vacuum-control' && method === 'stop') return 'ask'
  // The cycle is lost: it starts again from the beginning.
  if (cap === 'dishwasher' && method === 'stop') return 'ask'
  // Whatever leaves the house unwatched, or arms it with an opening left out, asks; arming alone does not.
  if (cap === 'alarm-panel') return method === 'arm' ? 'run' : 'ask'
  // Ends or interrupts whatever runs on it, for everyone who uses it.
  if (cap === 'workload' && (method === 'stop' || method === 'restart' || method === 'forceStop')) return 'ask'
  // Every device behind it is out of reach until it is back.
  if (cap === 'reboot') return 'ask'
  // Cuts the power of whatever is plugged in.
  if (cap === 'switch' && method === 'powerCycle') return 'ask'
  // Locking is the one command of a lock that lets nobody in.
  if (cap === 'lock-control') return method === 'lock' ? 'run' : 'ask'
  if (!isWayIn(device, cap)) return 'run'
  if (method === 'setPosition') return 'never'
  return cap === 'cover' && method === 'stop' ? 'run' : 'ask'
}
