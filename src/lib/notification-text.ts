/**
 * The notification text a hub row may carry.
 *
 * The hub does not send these fields yet and the names are provisional; the
 * ONE place that reads them off a raw row is {@link notificationTextFields}.
 */

export interface NotificationText {
  readonly notificationTitle?: string
  readonly notificationSubtitle?: string
  readonly notificationBody?: string
}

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
