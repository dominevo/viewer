/**
 * hub-features: what the hub says that its live connection can do, by its address (planning#1368). The host says what
 * it heard last; the hub itself says it on every connection, and that is newer.
 */
import type { HubWord } from '@dominevo/ui-library/media-player'

const plain = (hubUrl: string): string => hubUrl.replace(/\/+$/, '')

export class HubFeatures {
  private readonly known = new Map<string, readonly string[]>()
  private readonly heardHere = new Set<string>()
  private readonly told = new Set<() => void>()

  /** `null`: nothing is known of this hub yet. The same list until it says something else. */
  of(hubUrl: string): readonly string[] | null {
    return this.known.get(plain(hubUrl)) ?? null
  }

  /** From the host, with a camera. */
  remember(hubUrl: string, features: readonly string[] | undefined): void {
    if (features === undefined || this.heardHere.has(plain(hubUrl))) return
    this.keep(plain(hubUrl), features)
  }

  heard({ hubUrl, features }: HubWord): void {
    this.heardHere.add(plain(hubUrl))
    this.keep(plain(hubUrl), features)
  }

  readonly subscribe = (tell: () => void): (() => void) => {
    this.told.add(tell)
    return () => void this.told.delete(tell)
  }

  private keep(hubUrl: string, features: readonly string[]): void {
    const before = this.known.get(hubUrl)
    if (before !== undefined && before.join() === features.join()) return
    this.known.set(hubUrl, [...features])
    for (const tell of [...this.told]) tell()
  }
}
