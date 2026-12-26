/**
 * command-safety — THE decision whether a command of a device page is sent at once, after a question, or never
 * (planning#1422). The page's one sender (`use-page-commands.ts`) asks it for every control and every link, and the page
 * does not draw what is `never`; a control has no rule of its own.
 *
 * The rules are those of the hub's web card. A garage, a gate and a door are ways in: they stop at once, take no position,
 * and anything else asks. That is the default for such a device, so a control added later asks without being named here.
 * Every other cover, one with no role or a role not known here included, moves at once, as its web card does.
 */
import type { DeviceRole, HeroCall } from '@dominevo/types'

export type CommandRule = 'run' | 'ask' | 'never'

const WAYS_IN: ReadonlySet<string> = new Set<`${DeviceRole}`>(['cover-garage', 'cover-gate', 'cover-door'])

type Command = Pick<HeroCall, 'cap' | 'method'>

export function commandRule(role: string | null, { cap, method }: Command): CommandRule {
  // Ends the robot's task: it cannot be resumed from where it was.
  if (cap === 'vacuum-control' && method === 'stop') return 'ask'
  // Cuts the power of whatever is plugged in.
  if (cap === 'switch' && method === 'powerCycle') return 'ask'
  // Locking is the one command of a lock that lets nobody in.
  if (cap === 'lock-control') return method === 'lock' ? 'run' : 'ask'
  if (cap === 'siren') return method === 'stop' ? 'run' : 'ask'
  if (role === 'siren' && cap === 'timed-run' && method === 'runFor') return 'ask'
  if (role === null || !WAYS_IN.has(role)) return 'run'
  if (method === 'setPosition') return 'never'
  return cap === 'cover' && method === 'stop' ? 'run' : 'ask'
}
