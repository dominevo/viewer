/**
 * use-live-system — the hub connection's `System` as a render reads it. THE only way to read it during a render.
 *
 * `controller.getSystem()` is a getter over a mutable owner: the controller stays the same object while its system
 * appears (first connect) and changes its client and its address (`reconnect()`, a route switch). The React Compiler
 * caches the call by its argument, the controller, so a component mounted before the first connect kept `null` for as
 * long as it lived (planning#1757: the assistant was told "no hub" after every return from the background).
 *
 * The directive keeps this hook out of the compiler, so it reads at every render. The caller renders again when the
 * connection's state moves, which `useConnection()` gives it. In a callback or an effect `getSystem()` is called
 * directly. `scripts/check-live-system.mjs` refuses a new direct call in a render.
 */
import type { SystemController } from './system-controller.js'

type SystemOwner = Pick<SystemController, 'getSystem'>

export function useLiveSystem(controller: SystemOwner | null | undefined): ReturnType<SystemOwner['getSystem']> {
  'use no memo'
  return controller?.getSystem() ?? null
}
