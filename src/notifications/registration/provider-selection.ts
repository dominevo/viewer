import { FakeRegistrationProvider } from './fake-provider.js'
import type { PushRegistrationProvider } from './provider.js'

/**
 * The provider in use. No real one exists yet (the registration authority is
 * undecided), so a release build has none and the app stays "not registered".
 * The fake is reachable only in a development build with the explicit flag.
 */
export function selectRegistrationProvider(options: {
  readonly dev: boolean
  readonly fakeFlag: string | undefined
}): PushRegistrationProvider | null {
  if (options.dev && options.fakeFlag === '1') return new FakeRegistrationProvider()
  return null
}
