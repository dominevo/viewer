/** `BarTitle`, pure: the text of the numeric badge after a bar's title (host API 9). */
export const TITLE_BADGE_MAX = 99

/** `null` = no badge (absent or not a finite count); a count over the cap reads `99+`. A real `0` is drawn: it is an answer. */
export function titleBadgeText(count: number | null | undefined): string | null {
  if (count === null || count === undefined || !Number.isFinite(count)) return null
  const whole = Math.max(0, Math.floor(count))
  return whole > TITLE_BADGE_MAX ? `${String(TITLE_BADGE_MAX)}+` : String(whole)
}
