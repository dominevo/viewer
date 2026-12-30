/** Which state a remote pad is in (planning#1696). Pure. */
import type { RemoteDescription, RemoteLayout } from './remote-layout.js'

/**
 * `loading`: the hub has not answered. `ready`: the keys are drawn. `no-remote`: it answered, the device is no remote.
 * `no-layout`: a remote with nothing to draw. `unavailable`: not for this person. `failed`: the read failed.
 */
export type RemotePadStatus = 'loading' | 'ready' | 'no-remote' | 'no-layout' | 'unavailable' | 'failed'

export interface RemotePadFacts {
  readonly person: 'pending' | 'failed' | 'refused' | 'allowed'
  /** `undefined`: not answered. `null`: answered, and there is none. */
  readonly commands: RemoteDescription | null | undefined
  readonly layout: RemoteLayout | null | undefined
  readonly errors: readonly unknown[]
  readonly isForbidden: (error: unknown) => boolean
}

export function remotePadStatus({ person, commands, layout, errors, isForbidden }: RemotePadFacts): RemotePadStatus {
  if (person === 'pending') return 'loading'
  if (person === 'failed') return 'failed'
  if (person === 'refused' || errors.some(isForbidden)) return 'unavailable'
  // An answer in hand is kept: a later read that failed does not take the keys away.
  if (commands != null && commands.roles.length > 0 && layout != null) return 'ready'
  if (errors.length > 0) return 'failed'
  if (commands === undefined || layout === undefined) return 'loading'
  return commands === null || commands.roles.length === 0 ? 'no-remote' : 'no-layout'
}
