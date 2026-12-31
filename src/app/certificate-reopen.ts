/**
 * Opening the app again with the device certificate when nobody asked: at the
 * launch, or when the hub ended the session (D855).
 *
 * The certificate is kept per hub and stays its owner's when somebody else
 * signs in. So it reopens only the session of the person who was here: with
 * anybody else's, the end of HIS session would open the app as the certificate's
 * owner (planning#1562). Then the login screen is shown, where the certificate
 * can still be used on purpose.
 */
import { logoutFromHub } from '../auth/hub-logout.js'
import { userIdOf } from '../auth/session-token.js'
import type { ServerConfig, ServerStore } from '../connection/server-store.js'
import { deviceCertDeps } from '../device-cert/deps.js'
import { setAutoLogin } from '../device-cert/device-session.js'
import { signInWithDeviceCertificate, type AcceptSession } from '../device-cert/device-sign-in.js'
import type { DeviceSession } from '../device-cert/types.js'
import { log } from '../lib/logger.js'
import { allowCalls } from './person-data.js'
import { readPersonLeft } from './person-handover.js'

/** The session is not used: end it on the hub too, without holding anybody up. */
function endUnused(server: ServerConfig, session: DeviceSession): void {
  void logoutFromHub({
    serverUrl: server.serverUrl,
    token: session.token,
    refreshToken: session.refreshToken,
    everywhere: false,
  }).catch((err: unknown) => {
    log.warn('device-cert', 'Unused certificate session could not be ended', {
      message: err instanceof Error ? err.message : String(err),
    })
  })
}

/**
 * The access token of the reopened session, stored; or `null`.
 * `overtaken` = somebody signed in or out since: the hub's slot is his.
 */
export async function reopenWithCertificate(
  store: ServerStore,
  server: ServerConfig,
  overtaken: () => boolean = () => false,
  /** Told when the hub was not asked, or did not answer: `null` then refuses nothing. */
  onNoAnswer?: () => void,
): Promise<string | null> {
  const accept: AcceptSession = async (session) => {
    const left = await readPersonLeft(server.id)
    const ended = left?.userId ?? null
    // Nobody known was here: whoever left it unsaid is cleared as another person.
    const anothers = ended !== null && ended !== userIdOf(session.token)
    if (overtaken()) {
      endUnused(server, session)
      return false
    }
    if (!anothers) return true
    log.info('device-cert', 'The certificate belongs to another person than the session that ended; not used')
    endUnused(server, session)
    await setAutoLogin(deviceCertDeps, server.id, false)
    return false
  }
  const token = await signInWithDeviceCertificate(store, server, accept, undefined, onNoAnswer)
  if (token !== null) await allowCalls(server.id)
  return token
}
