/** How long ago something was, in the coarsest unit that says it ("12 min", "3 h", "2 days"). */
import { useEffect, useState } from 'react'
import type { Translate } from '../data/export-format.js'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export interface Age {
  readonly unit: 'now' | 'minutes' | 'hours' | 'days'
  readonly count: number
}

export function ageOf(at: number, now: number): Age {
  const past = Math.max(0, now - at)
  if (past < MINUTE) return { unit: 'now', count: 0 }
  if (past < HOUR) return { unit: 'minutes', count: Math.floor(past / MINUTE) }
  if (past < DAY) return { unit: 'hours', count: Math.floor(past / HOUR) }
  return { unit: 'days', count: Math.floor(past / DAY) }
}

/** `changed` = it has held since then ("for 12 min"); `updated` = it was read then ("12 min ago"). */
export function sinceText(since: { readonly at: number; readonly kind: 'updated' | 'changed' }, now: number, t: Translate): string {
  const { unit, count } = ageOf(since.at, now)
  if (unit === 'now') return t('v2.devicePage.age.now')
  const age = t(`v2.devicePage.age.${unit}`, { count })
  return t(since.kind === 'changed' ? 'v2.devicePage.age.for' : 'v2.devicePage.age.ago', { age })
}

/** The time now, moved on every half minute while the page is on screen. */
export function useClock(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), MINUTE / 2)
    return () => clearInterval(id)
  }, [])
  return now
}
