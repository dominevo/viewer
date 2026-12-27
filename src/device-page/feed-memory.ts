/**
 * feed-memory — the last feed asked of each feeder, kept outside the page that asked (planning#1422): closing the page and
 * opening it again must neither offer Feed before the rest is over nor lose that nobody knows whether the food came out.
 *
 * In memory only, by hub and device; `forgetFeeds` runs with the rest of a person's memory (`app/person-data.ts`), and a
 * feed that ends after that changes nothing.
 */
import { create } from 'zustand'

import type { CommandOutcome } from '../data/use-accessory-controls.js'

/** Food was dispensed, or may have been: the feeder needs this long to say so, and until then nothing more is. */
export const FEED_REST_MS = 10_000

interface FeedEntry {
  /** From the tap to the end of the rest; `null` = another feed may be asked. */
  readonly stage: 'asking' | 'sending' | 'resting' | null
  /** The last feed ended without the hub saying that it was done. */
  readonly unknown: boolean
  readonly claim: number
}
type Feeds = Readonly<Record<string, FeedEntry>>

export const useFeedMemory = create<{ readonly feeds: Feeds }>(() => ({ feeds: {} }))

export const feedKey = (serverId: string | null, deviceId: number): string => `${serverId ?? ''}:${deviceId}`

let claims = 0
let rests: ReadonlySet<ReturnType<typeof setTimeout>> = new Set()

const entryOf = (key: string): FeedEntry | undefined => useFeedMemory.getState().feeds[key]
const put = (key: string, entry: FeedEntry): void => useFeedMemory.setState(({ feeds }) => ({ feeds: { ...feeds, [key]: entry } }))
/** Only the feed that holds the claim may move it on. */
function move(key: string, claim: number, part: Partial<Omit<FeedEntry, 'claim'>>): boolean {
  const entry = entryOf(key)
  if (entry?.claim !== claim) return false
  put(key, { ...entry, ...part })
  return true
}

/** At the tap, the question included; `null` = a feed is on its way or rests. */
export function claimFeed(key: string): number | null {
  const entry = entryOf(key)
  if (entry !== undefined && entry.stage !== null) return null
  claims += 1
  put(key, { stage: 'asking', unknown: entry?.unknown ?? false, claim: claims })
  return claims
}

export const feedIsSent = (key: string, claim: number): void => void move(key, claim, { stage: 'sending' })

/** Only a feed that certainly did not happen may be asked again at once, and it leaves what was not known before it. */
export function endFeed(key: string, claim: number, outcome: CommandOutcome): void {
  if (outcome === 'not-sent') return void move(key, claim, { stage: null })
  if (!move(key, claim, { stage: 'resting', unknown: outcome !== 'done' })) return
  const rest = setTimeout(() => {
    rests = new Set([...rests].filter((other) => other !== rest))
    move(key, claim, { stage: null })
  }, FEED_REST_MS)
  rests = new Set([...rests, rest])
}

/** The feeder itself says that it dispenses: the food did come out. */
export function feedIsKnown(key: string): void {
  const entry = entryOf(key)
  if (entry?.unknown === true) put(key, { ...entry, unknown: false })
}

export function forgetFeeds(): void {
  rests.forEach(clearTimeout)
  rests = new Set()
  useFeedMemory.setState({ feeds: {} })
}
