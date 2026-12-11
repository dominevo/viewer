/**
 * history-target-visual — what the leading frame of a History row shows when it
 * has no image of its own (planning#1071): the icon of the row's TARGET.
 *
 * Pure and RN-free so the decision is unit-testable. The caller joins
 * `entry.targetId` against the caller's own targets (the Targets tab's query)
 * and the kind catalogue; anything it cannot join is the neutral Bell, never a
 * blank frame.
 */
import type { Target, TargetKind } from '../../data/notification-center.js'

export type TargetVisual =
  /** The target's bucket icon (#1042). */
  | { readonly kind: 'bucket'; readonly iconId: string }
  /** The target kind's brand icon, drawn by `NotifierIcon`. */
  | { readonly kind: 'brand'; readonly targetKind: TargetKind }
  | { readonly kind: 'bell' }

/**
 * The seam for buckets, which do not exist yet (#1042): once a target carries a
 * bucket icon, read it here and nowhere else. Until then there is none, and
 * the kind icon is what a row shows.
 */
export function bucketIconOf(_target: Target): string | undefined {
  return undefined
}

export function resolveTargetVisual(
  target: Target | undefined,
  kinds: readonly TargetKind[],
  bucketIcon?: string,
): TargetVisual {
  if (target === undefined) return { kind: 'bell' }
  if (bucketIcon !== undefined && bucketIcon.length > 0) return { kind: 'bucket', iconId: bucketIcon }
  const targetKind = kinds.find((k) => k.kind === target.kind && k.addonId === target.addonId)
    ?? kinds.find((k) => k.kind === target.kind)
  return targetKind === undefined ? { kind: 'bell' } : { kind: 'brand', targetKind }
}
