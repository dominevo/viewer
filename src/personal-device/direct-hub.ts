/** `direct-report.ts` wired to this app: the saved hubs, their sessions, the one renewer and the platform's fetch. */
import { fetch as platformFetch } from 'expo/fetch'
import { asyncKvStore } from '../app/kv-async-storage.js'
import { secureKvStore } from '../app/kv-secure-storage.js'
import { renewSessionInBackground } from '../app/shared-renewer.js'
import type { FetchLike } from '../auth/hub-auth-wire.js'
import { ServerStore } from '../connection/server-store.js'
import { flushLogFile, log } from '../lib/logger.js'
import { createDirectReports, httpsAddresses, type DirectReports } from './direct-report.js'
import { provenAddresses } from './proven-address.js'

/**
 * A redirect ends the request instead of moving on with the token and the positions. `expo/fetch` hands the mode to the
 * platform (iOS answers the redirect question with "no", Android's client is built not to follow); React Native's own
 * fetch, which a build may have as the global one, ignores it.
 */
export const fetchWithoutRedirects: FetchLike = (url, init) => platformFetch(url, { ...init, redirect: 'error' })

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

export const directReports: DirectReports = createDirectReports({
  now: () => Date.now(),
  addresses: async (serverId) => {
    const server = (await store.getServers()).find((saved) => saved.id === serverId)
    return server === undefined ? [] : httpsAddresses(await store.getEndpoints(serverId), server.serverUrl)
  },
  token: (serverId) => store.getToken(serverId),
  renew: renewSessionInBackground,
  fetchFn: fetchWithoutRedirects,
  proven: provenAddresses,
  log: (attempt) => {
    log.info('personal-device', 'report with the app closed', attempt)
    // The OS may end the process before the next flush.
    void flushLogFile()
  },
})
