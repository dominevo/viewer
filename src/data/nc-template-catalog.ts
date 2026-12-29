/** What the served template catalog says about the hub, and what this build puts back into it. */
import {
  NC_TEMPLATE_HELD_BACK_SYSTEM_EVENT_KINDS,
  NC_TEMPLATE_VARS,
  isHeldBackTemplateVar,
} from '@dominevo/types/client'
import type { NcSystemEventKind, NcTemplateVarDescriptor } from './notification-center.js'

/**
 * Put back the system-event kinds the HUB held back from the served catalog
 * (D642 review M3) — the admin's `restoreHeldBackKinds`, same rule.
 *
 * The hub drops `NC_TEMPLATE_HELD_BACK_SYSTEM_EVENT_KINDS` from every served
 * descriptor because an installed VIEWER parses the catalog whole with a strict
 * kind enum. This build knows those kinds, so it restores them from its own
 * `NC_TEMPLATE_VARS`, for descriptors of the same name only, and only the
 * held-back kinds. The served catalog stays the authority for everything else,
 * and a descriptor this build does not know is passed through untouched.
 */
export function restoreHeldBackKinds(
  served: readonly NcTemplateVarDescriptor[],
): NcTemplateVarDescriptor[] {
  return served.map((descriptor) => {
    const own = NC_TEMPLATE_VARS.find((local) => local.name === descriptor.name)
    const servedKinds = descriptor.systemEventKinds
    if (own?.systemEventKinds === undefined || servedKinds === undefined) return descriptor
    const kept = (kind: NcSystemEventKind): boolean =>
      servedKinds.includes(kind) || NC_TEMPLATE_HELD_BACK_SYSTEM_EVENT_KINDS.includes(kind)
    const restored = own.systemEventKinds.filter(kept)
    const newer = servedKinds.filter((kind) => !restored.includes(kind))
    return { ...descriptor, systemEventKinds: [...restored, ...newer] }
  })
}

/**
 * Put back the WHOLE descriptors the hub holds back from the served catalog
 * (D647) — the admin's `restoreHeldBackVars`, same rule. The state-summary
 * vocabulary (`{{summaryText}}`, `{{summaryBattery}}`, …) is served to no one,
 * because an installed viewer that predates the delivery axis would offer it
 * on every instant system rule. This build reads the axis, so it appends them
 * from its own `NC_TEMPLATE_VARS`, only when the hub did not serve one of that
 * name.
 */
export function restoreHeldBackVars(served: readonly NcTemplateVarDescriptor[]): NcTemplateVarDescriptor[] {
  const names = new Set(served.map((descriptor) => descriptor.name))
  const held = NC_TEMPLATE_VARS.filter((d) => isHeldBackTemplateVar(d) && !names.has(d.name))
  return [...served, ...held]
}

/**
 * Does this hub KEEP a summary it is sent (D647)? Read off the template
 * catalog it SERVED, before this build restores anything into it: a D647 hub
 * declares the delivery axis on its own descriptors (`{{eventKind}}` is
 * `systemEventDeliveries: ['instant']`), and an older one has never heard of
 * the key. `false` for an older hub AND for a catalog nobody answered — the
 * caller must treat both as "not known to keep it" (D315).
 */
export function hubKeepsSummaryDelivery(served: readonly NcTemplateVarDescriptor[] | undefined): boolean {
  return served !== undefined && served.some((descriptor) => descriptor.systemEventDeliveries !== undefined)
}
