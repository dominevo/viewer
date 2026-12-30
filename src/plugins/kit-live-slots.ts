/**
 * The places of the live pictures of the kit (`KitCameraPicture`, planning#1696). Each open picture is a player of its
 * own (a web view on a phone), so only so many are open at once; the others stay stills and take a free place in order.
 * The camera grid has no such number: its wall is ONE page that draws every tile.
 */
export const KIT_MAX_LIVE_PICTURES = 4

/** `bumped`: a person's ask had a place and a later tap elsewhere took it. */
export type LiveSlotStatus = 'none' | 'waiting' | 'granted' | 'bumped'

interface Claim {
  /** When the person asked; `null` for a picture that is live by itself. */
  readonly askedAt: number | null
  readonly since: number
  readonly status: Exclude<LiveSlotStatus, 'none'>
}

const claims = new Map<object, Claim>()
const listeners = new Set<() => void>()
let turn = 0

/** A person's asks first, the newest first; then the others in the order they came. */
function settle(): void {
  const ordered = [...claims.entries()].sort(([, a], [, b]) => {
    if (a.askedAt !== null || b.askedAt !== null) return (b.askedAt ?? -1) - (a.askedAt ?? -1)
    return a.since - b.since
  })
  ordered.forEach(([token, claim], index) => {
    const lost = claim.askedAt !== null && claim.status !== 'waiting'
    const status = index < KIT_MAX_LIVE_PICTURES ? 'granted' : lost ? 'bumped' : 'waiting'
    if (status !== claim.status) claims.set(token, { ...claim, status })
  })
  for (const listener of [...listeners]) listener()
}

export const liveSlots = {
  /** Ask for a place. The returned function gives it back. */
  claim(token: object, asked: boolean): () => void {
    turn += 1
    claims.set(token, { askedAt: asked ? turn : null, since: turn, status: 'waiting' })
    settle()
    return () => {
      claims.delete(token)
      settle()
    }
  },
  /** A tap on a picture that already claims a place, or the end of one. */
  setAsked(token: object, asked: boolean): void {
    const claim = claims.get(token)
    if (claim === undefined || (claim.askedAt !== null) === asked) return
    turn += 1
    claims.set(token, { ...claim, askedAt: asked ? turn : null, status: claim.status === 'bumped' ? 'waiting' : claim.status })
    settle()
  },
  status(token: object): LiveSlotStatus {
    return claims.get(token)?.status ?? 'none'
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}
