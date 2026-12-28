/** The words of a device type: the locale's key, and the English name shown for a type the locale does not know. */

/** The i18n key naming one device type (`v2.nc.deviceType.<type>`). */
export function deviceTypeLabelKey(type: string): string {
  return `v2.nc.deviceType.${type}`
}

/** "media-player" → "Media player". */
export function deviceTypeLabel(type: string): string {
  const spaced = type.replaceAll('-', ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
