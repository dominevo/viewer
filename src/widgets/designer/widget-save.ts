/**
 * What a designer Save does, as pure rules: whether the list may be written yet, and the list a draft makes.
 */
import { WidgetDesignSchema, widgetDesignBoundsViolation } from '@dominevo/types/client'
import type { AccountSyncStatus } from '../../account/account-settings-sync.js'
import { designFromDraft, listWithDesign, type WidgetDraft } from './widget-draft.js'

/**
 * The hub's list is known well enough to write one entry into it. A Save replaces the whole list on the hub, so
 * writing before the list arrived would drop every design the hub holds. Known = a copy exists (cache or hub), or the
 * hub answered with no list, or it keeps no account settings at all (a local-only list).
 */
export function listReadyToWrite(raw: unknown, status: AccountSyncStatus, hubKey: string | null): boolean {
  if (raw !== undefined) return true
  // A `synced` counts only for the hub it describes: after a switch the previous hub's answer is not this one's.
  if (status.state === 'synced') return hubKey !== null && status.syncedFor === hubKey
  return status.state === 'local-only' && status.unavailable !== undefined
}

export type SavePlan =
  | { readonly kind: 'ok'; readonly list: readonly unknown[] }
  | { readonly kind: 'notReady' }
  | { readonly kind: 'invalid' }

/**
 * The list to store for `draft`, or why not. The design is built once and checked against the v2 envelope; the
 * built record goes in the list.
 */
export function planSave(raw: unknown, ready: boolean, draft: WidgetDraft): SavePlan {
  if (!ready) return { kind: 'notReady' }
  const record = designFromDraft(draft)
  const parsed = WidgetDesignSchema.safeParse(record)
  if (!parsed.success || widgetDesignBoundsViolation(parsed.data) !== null) return { kind: 'invalid' }
  return { kind: 'ok', list: listWithDesign(raw, record) }
}

/** What a Save reports back to the form. */
export type SaveResult = 'saved' | Exclude<SavePlan['kind'], 'ok'>
