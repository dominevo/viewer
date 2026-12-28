/**
 * The notification text a timeline frame shows when it has no picture.
 * Pure, so the layout choice is unit-tested.
 */
import type { NotificationText } from '../../../lib/notification-text.js'

/** Below this the frame holds a glyph and a title line; no room for a body. */
export const THUMB_TEXT_BODY_MIN_HEIGHT_PX = 64

/** Body lines shown when the frame is tall enough. */
export const THUMB_TEXT_BODY_LINES = 3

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
