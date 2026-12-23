/**
 * The pages of Settings (planning#1118), pure.
 *
 * Settings is ONE list: an "App" group (the device-wide pages) and a "Servers" group (one page per saved server,
 * the active one first). A wide window shows the list on the left and the selected page on the right; a phone
 * pushes the page. Which page is open is the `page` route parameter, so it survives a reload and the back button
 * works. `app:<id>` is a device-wide page, `server:<id>` the page of a saved server.
 */
import { orderServers } from '../../navigation/user-menu.js'

export const SETTINGS_PATH = '/general-settings'
export const PAGE_PARAM = 'page'

export const APP_PAGES = ['general', 'assistant', 'watch', 'widgets', 'diagnostics', 'about'] as const
export type AppPageId = (typeof APP_PAGES)[number]

/** The pages that exist only where a watch or a Home Screen widget can (iOS). */
const IOS_ONLY_PAGES: readonly AppPageId[] = ['watch', 'widgets']

/**
 * The Assistant page (planning#1520) is drawn and not offered yet. While this is off the page is in no list and no
 * route opens it, AND the shell's assistant has no engine (`kitAiEngines` in `plugins/kit-ai.ts`): the device
 * engine exists, but an assistant the person has no page to turn off must not answer an app. This constant is the
 * one switch for both, so the release that lists the page is the release that starts the engines.
 */
export const ASSISTANT_PAGE_LISTED = false

/**
 * The pages this platform lists: Watch and Widgets & complications exist only on iOS (a route naming one elsewhere
 * still resolves), and Assistant only once it is offered.
 */
export function appPagesFor(os: string, assistantListed: boolean = ASSISTANT_PAGE_LISTED): readonly AppPageId[] {
  return APP_PAGES.filter((id) => (id === 'assistant' ? assistantListed : !IOS_ONLY_PAGES.includes(id) || os === 'ios'))
}

/** A page that lays out its own scroll (a sticky preview and a save bar), so the screen does not wrap it in one. */
export function pageOwnsScroll(page: SettingsPage | null): boolean {
  return page !== null && page.kind === 'app' && page.id === 'widgets'
}

/** i18n key of each App page's row. */
export const APP_PAGE_LABEL_KEYS: Readonly<Record<AppPageId, string>> = {
  general: 'v2.settingsHome.pageGeneral',
  assistant: 'v2.settingsHome.pageAssistant',
  watch: 'v2.settingsHome.pageWatch',
  widgets: 'v2.settingsHome.pageWidgets',
  diagnostics: 'v2.settingsHome.pageDiagnostics',
  about: 'v2.settingsHome.pageAbout',
}

export type SettingsPage =
  | { readonly kind: 'app'; readonly id: AppPageId }
  | { readonly kind: 'server'; readonly serverId: string }

const APP_PREFIX = 'app:'
const SERVER_PREFIX = 'server:'

export function pageParam(page: SettingsPage): string {
  return page.kind === 'app' ? `${APP_PREFIX}${page.id}` : `${SERVER_PREFIX}${page.serverId}`
}

function isAppPageId(value: string): value is AppPageId {
  return APP_PAGES.some((id) => id === value)
}

/** The page a route parameter names; `null` for anything else (an unknown page is no page). */
export function parsePage(raw: unknown): SettingsPage | null {
  if (typeof raw !== 'string') return null
  if (raw.startsWith(APP_PREFIX)) {
    const id = raw.slice(APP_PREFIX.length)
    return isAppPageId(id) ? { kind: 'app', id } : null
  }
  if (raw.startsWith(SERVER_PREFIX)) {
    const serverId = raw.slice(SERVER_PREFIX.length)
    return serverId === '' ? null : { kind: 'server', serverId }
  }
  return null
}

/** A page naming a server that is no longer saved, or the Assistant page while it is not offered, falls back to nothing selected. */
export function resolvePage(
  raw: unknown,
  savedServerIds: readonly string[],
  assistantListed: boolean = ASSISTANT_PAGE_LISTED,
): SettingsPage | null {
  const page = parsePage(raw)
  if (page === null) return null
  if (page.kind === 'app') return page.id === 'assistant' && !assistantListed ? null : page
  return savedServerIds.includes(page.serverId) ? page : null
}

/** The page shown beside the list when none is chosen: the first App page, so the right pane is never empty. */
export const DEFAULT_WIDE_PAGE: SettingsPage = { kind: 'app', id: 'general' }

/** The route that opens a page. */
export function pageHref(page: SettingsPage): { readonly pathname: string; readonly params: Record<string, string> } {
  return { pathname: SETTINGS_PATH, params: { [PAGE_PARAM]: pageParam(page) } }
}

/** The Servers group, top to bottom: the active server first, then the most recently used. */
export function serversForList<T extends { readonly id: string; readonly lastUsedAt?: number }>(
  servers: readonly T[],
  activeId: string | null,
): readonly T[] {
  return orderServers(servers, activeId)
}

/** What the connection state of a server's page and row says. */
export type ServerStatusKind = 'connected' | 'connecting' | 'unknown' | 'unreachable' | 'signed-out'

export function statusKind(reach: 'checking' | 'unknown' | 'reachable' | 'unreachable' | 'signed-out'): ServerStatusKind {
  switch (reach) {
    case 'reachable':
      return 'connected'
    case 'checking':
      return 'connecting'
    case 'unknown':
      return 'unknown'
    case 'unreachable':
      return 'unreachable'
    case 'signed-out':
      return 'signed-out'
  }
}

/** The status dot of a row is lit only for a server that answered. */
export function statusDotLit(kind: ServerStatusKind): boolean {
  return kind === 'connected'
}

/** A server nobody has asked yet is a hollow dot: neither lit nor the grey of "not reachable". */
export function statusDotHollow(kind: ServerStatusKind): boolean {
  return kind === 'unknown'
}

/**
 * i18n key of the connection state, as the page header and the row subtitle say it. `unknown` has NO key: a server
 * nobody has asked yet is not claimed absent, so it is drawn as a hollow dot and says nothing.
 */
export const STATUS_KEYS: Readonly<Record<Exclude<ServerStatusKind, 'unknown'>, string>> = {
  connected: 'v2.settingsHome.statusConnected',
  connecting: 'v2.settingsHome.statusConnecting',
  unreachable: 'v2.settingsHome.statusUnreachable',
  'signed-out': 'v2.settingsHome.statusSignedOut',
}
