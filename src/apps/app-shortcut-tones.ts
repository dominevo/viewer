/**
 * The tone of an app's tile in the shortcut widget (planning#1824). An app declares no colour, so each one gets a tone
 * here, the ONE place: a key of the filled roles the palette already has (`tokens.ts` -> the generated native palette).
 * An app without a row gets a tone derived from its id, so it keeps the same one on every phone and after every update.
 */
import type { AppShortcutToneKey } from 'dominevo-push-kit'

/** Every tone, in the order an unknown app is spread over. Never reordered: the order is what keeps a derived tone stable. */
export const APP_SHORTCUT_TONES: readonly AppShortcutToneKey[] = ['info', 'success', 'heat', 'danger', 'warning', 'primary']

/** The apps that exist today, by app id. */
export const APP_SHORTCUT_TONE_BY_ID: Readonly<Record<string, AppShortcutToneKey>> = {
  viewer: 'info',
  calendar: 'danger',
  notifications: 'warning',
  media: 'heat',
  'language-practice': 'success',
  admin: 'primary',
  'admin-native': 'primary',
}

/** A small stable hash of the id (FNV-1a, 32 bit): the same everywhere, whatever the engine. */
function idHash(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

export function appShortcutTone(appId: string): AppShortcutToneKey {
  return APP_SHORTCUT_TONE_BY_ID[appId] ?? APP_SHORTCUT_TONES[idHash(appId) % APP_SHORTCUT_TONES.length] ?? 'primary'
}
