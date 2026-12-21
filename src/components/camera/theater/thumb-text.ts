/**
 * The notification text a timeline frame shows when it has no picture.
 *
 * The hub does not send these fields yet and the names are provisional; the
 * ONE place that reads them off a raw row is {@link notificationTextFields}.
 * Pure, so the mapping and the layout choice are unit-tested.
 */

export interface NotificationText {
  readonly notificationTitle?: string
  readonly notificationSubtitle?: string
  readonly notificationBody?: string
}

/** Below this the frame holds a glyph and a title line; no room for a body. */
export const THUMB_TEXT_BODY_MIN_HEIGHT_PX = 64

/** Body lines shown when the frame is tall enough. */
export const THUMB_TEXT_BODY_LINES = 3

function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/** Read the three optional text fields off a raw hub row, defensively. */
export function notificationTextFields(row: Readonly<Record<string, unknown>>): NotificationText {
  const title = cleanText(row.notificationTitle)
  const subtitle = cleanText(row.notificationSubtitle)
  const body = cleanText(row.notificationBody)
  return {
    ...(title !== undefined ? { notificationTitle: title } : {}),
    ...(subtitle !== undefined ? { notificationSubtitle: subtitle } : {}),
    ...(body !== undefined ? { notificationBody: body } : {}),
  }
}

export type ThumbFallbackLayout =
  | { readonly mode: 'icon' }
  | {
      readonly mode: 'text'
      readonly title: string | null
      readonly subtitle: string | null
      readonly body: string | null
      readonly bodyLines: number
    }

/** Which no-image fallback a frame draws: the class icon alone, or the text. */
export function thumbFallbackLayout(text: NotificationText, height: number): ThumbFallbackLayout {
  const title = text.notificationTitle ?? null
  const subtitle = text.notificationSubtitle ?? null
  const rawBody = text.notificationBody ?? null
  if (title === null && subtitle === null && rawBody === null) return { mode: 'icon' }
  const showBody = rawBody !== null && height >= THUMB_TEXT_BODY_MIN_HEIGHT_PX
  return {
    mode: 'text',
    title,
    subtitle,
    body: showBody ? rawBody : null,
    bodyLines: showBody ? THUMB_TEXT_BODY_LINES : 0,
  }
}
