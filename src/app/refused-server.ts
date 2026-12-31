/**
 * A saved server nobody is looking at, whose renewal the hub refused (planning#1756): the device certificate is tried,
 * as for the server on screen, and only when that is refused too is the session given up and what it held on this phone
 * settled. A certificate that could not be asked ends nothing. One try at a time per server, and no second one in the
 * same run unless the first reopened the session. The server on screen is the app's own to judge.
 */
import type { SessionRenewer } from '../auth/session-renewer.js'
import type { ServerStore } from '../connection/server-store.js'
import { log } from '../lib/logger.js'
import { reopenWithCertificate } from './certificate-reopen.js'
import { notePersonLeaving, settleArrival, settleNobody } from './person-handover.js'

export interface RefusedServers {
  settle(serverId: string): Promise<void>
  /** A new run of the app: every server may be tried again. */
  forgetAll(): void
}

export function createRefusedServers(deps: {
  readonly store: ServerStore
  readonly renewer: Pick<SessionRenewer, 'forget' | 'generation'>
}): RefusedServers {
  const { store, renewer } = deps
  const tried = new Set<string>()

  async function attempt(serverId: string): Promise<void> {
    // Skipped is not tried: it may be refused again once another server is on screen.
    if ((await store.getActiveServerId()) === serverId) return void tried.delete(serverId)
    const server = (await store.getServers()).find((s) => s.id === serverId)
    const token = await store.getToken(serverId)
    if (server === undefined || token === null) return
    await renewer.forget(serverId)
    // A sign-out or a sign-in from here on wins: the slot is no longer this session's.
    const session = renewer.generation(serverId)
    const overtaken = (): boolean => renewer.generation(serverId) !== session
    await notePersonLeaving(serverId, token)
    let unanswered = false
    const reopened = await reopenWithCertificate(store, server, overtaken, () => {
      unanswered = true
    })
    if (overtaken()) return
    if (reopened !== null) {
      tried.delete(serverId)
      await settleArrival(server, reopened)
      return
    }
    if (unanswered) return
    await store.clearToken(serverId, 'hub-refused-session')
    if (!overtaken()) await settleNobody(server)
  }

  return {
    async settle(serverId) {
      // Taken before the first await: a second refusal arriving meanwhile is the same try.
      if (tried.has(serverId)) return
      tried.add(serverId)
      await attempt(serverId).catch((err: unknown) => {
        log.warn('session', 'A refused server could not be settled', { message: err instanceof Error ? err.message : String(err) })
      })
    },
    forgetAll: () => tried.clear(),
  }
}
