/** Which hub and person a form of the kit is drawn for, as a value that is safe to keep: it changes with either. */
import { useServer } from '../app/ServerProvider.js'
import { sessionDiscriminator } from '../app/session-key.js'

export function useKitSessionKey(): string {
  const { server, sessionToken, personEpoch } = useServer()
  return `${server?.serverUrl ?? ''}|${personEpoch}|${sessionDiscriminator(sessionToken)}`
}
