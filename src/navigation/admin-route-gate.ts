/**
 * Whether an admin-only route may render (pure; the React binding is `AdminRouteGate.tsx`).
 *
 * Fail-closed: only an ANSWER that says admin renders. `pending` waits, and anything else (a viewer, a failed
 * read) leaves. Hiding the route is for convenience; it holds no data the hub would refuse.
 */
import type { AdminVerdict } from '../data/use-me.js'

export type AdminRouteDecision = 'wait' | 'render' | 'redirect'

export function adminRouteDecision(verdict: AdminVerdict): AdminRouteDecision {
  if (verdict === 'admin') return 'render'
  return verdict === 'pending' ? 'wait' : 'redirect'
}
