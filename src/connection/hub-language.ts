/**
 * hub-language — the app's current UI language, as the hub should see it.
 *
 * Over plain HTTP the SDK calls this getter on every request (the
 * `x-dominevo-lang` header). Over the WebSocket it is one `lang` connection
 * param of the handshake: the hub keeps the language the socket was OPENED in,
 * so a switch in Settings reaches it only with the next socket. What must
 * follow the switch asks through `SystemController.requestClient()`. Reads the shared i18next instance the app initialises in
 * `app/i18n.ts`; kept free of that module so the connection layer does not
 * load native modules.
 */
import i18n from 'i18next'

/** `it`, `it-IT` → `it`; nothing resolved yet → `undefined` (the header is omitted). */
export function hubLanguage(): string | undefined {
  return languageBase(i18n.language)
}

/** The two-letter base of a language tag. */
export function languageBase(tag: unknown): string | undefined {
  if (typeof tag !== 'string' || tag.length === 0) return undefined
  return tag.slice(0, 2).toLowerCase()
}
