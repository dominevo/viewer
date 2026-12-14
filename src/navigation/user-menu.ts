/**
 * user-menu — the saved-server ordering and avatar rules, pure.
 *
 * The saved servers are managed in Settings → Servers (switch, add, sign out, remove); the shell sheet's merged user row
 * leads to the active server's page there. The current server comes first, then the most recently used.
 */
export interface ServerListItem {
  readonly id: string
  readonly lastUsedAt?: number
}

/** Current server first, then the most recently used. */
export function orderServers<T extends ServerListItem>(servers: readonly T[], activeId: string | null): readonly T[] {
  return [...servers].sort((a, b) => {
    if (a.id === activeId) return -1
    if (b.id === activeId) return 1
    return (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0)
  })
}

/** One uppercase initial for the avatar; `?` for a name not known yet. */
export function userInitial(name: string | null | undefined): string {
  const first = (name ?? '').trim().charAt(0)
  return first === '' ? '?' : first.toLocaleUpperCase()
}
