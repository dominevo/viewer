/**
 * inbox-tracker — which file handles still hold an inbox open. The inbox folder is deleted when the last of its
 * handles is released.
 */
export interface InboxTracker {
  /** Remember that `handles` came from `inboxId`. */
  readonly track: (inboxId: string, handles: readonly string[]) => void
  /** A handle was released: the id of the inbox it emptied, else `null` (still held, or not ours). */
  readonly release: (handle: string) => string | null
  readonly held: (inboxId: string) => boolean
  /** Whether this handle is still unreleased. */
  readonly live: (handle: string) => boolean
  /** Forget everything (test seam). */
  readonly clear: () => void
}

export function createInboxTracker(): InboxTracker {
  const handlesByInbox = new Map<string, Set<string>>()
  const inboxByHandle = new Map<string, string>()
  return {
    track(inboxId, handles) {
      const set = handlesByInbox.get(inboxId) ?? new Set<string>()
      for (const handle of handles) {
        set.add(handle)
        inboxByHandle.set(handle, inboxId)
      }
      handlesByInbox.set(inboxId, set)
    },
    release(handle) {
      const inboxId = inboxByHandle.get(handle)
      if (inboxId === undefined) return null
      inboxByHandle.delete(handle)
      const set = handlesByInbox.get(inboxId)
      set?.delete(handle)
      if (set === undefined || set.size > 0) return null
      handlesByInbox.delete(inboxId)
      return inboxId
    },
    held: (inboxId) => handlesByInbox.has(inboxId),
    live: (handle) => inboxByHandle.has(handle),
    clear() {
      handlesByInbox.clear()
      inboxByHandle.clear()
    },
  }
}
