import type { RegistrationState } from './coordinator.js'

/** The locale key of the one status line, plus the reason key part when it failed. */
export function registrationStatusKey(state: RegistrationState): { readonly key: string; readonly reason?: string } {
  switch (state.kind) {
    case 'registered':
      return { key: 'v2.notifications.regOk' }
    case 'failed':
      return { key: 'v2.notifications.regFailed', reason: state.reason }
    case 'not-registered':
      return { key: 'v2.notifications.regNone' }
  }
}
