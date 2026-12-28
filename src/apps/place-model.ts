/**
 * place-model — what the shell may remember about where a person was in an app (planning#1685), as pure rules.
 *
 * A framed app has a hub path, a native (rn-plugin) app a navigation state or places it names itself. All are written to this device
 * (`place-memory.ts`), so what goes in is decided here: no sign-in or refusal page, nothing that looks like a
 * credential or a one-time code, only plain JSON, all of it bounded. What comes back is parsed the same way:
 * an old or damaged document loses the entries it cannot prove, it never throws.
 */
import { isRecord } from '../data/cap-query.js'
import type { NavigationStateLike, StoredRoute, StoredState } from '../plugins/plugin-nav-memory.js'
import { isSameOriginNext } from './admin-frame.js'

/** Openings in a row that may end badly on a remembered place before it is dropped. */
export const MAX_FAILED_OPENINGS = 2
/** Apps remembered per kind; the ones used longest ago go first. */
export const MAX_PLACES = 24
/** The longest navigation state written, as JSON text. */
export const MAX_NAV_STATE_LENGTH = 16_000
/** Route names remembered as "starts playing by itself", per app. */
export const MAX_PLAYING_NAMES = 20
const MAX_DEPTH = 8
/** The longest place an app may keep under one name, as JSON text (`plugins/kit-place.ts`). */
export const MAX_KIT_PLACE_LENGTH = 1_000
/** Names one app may keep; its own oldest go first. */
export const MAX_KIT_PLACES_PER_APP = 8
/** Places kept under names, for all the apps together. */
const MAX_KIT_PLACES = 96
const MAX_KIT_PLACE_NAME_LENGTH = 64
/** The longest section id written. */
const MAX_SECTION_ID_LENGTH = 64

// ── Framed apps ──────────────────────────────────────────────────────────────────────────────────

/** Pages that belong to a sign-in or an approval, by first path segment. */
const AUTH_PAGES: ReadonlySet<string> = new Set(['login', 'logout', 'change-password', 'approve', 'api', 'auth', 'oauth'])
const REFUSAL_PAGE = 'access-denied'
/** Pages that play as soon as they open: coming back to one would start it with nobody asking. */
const PLAYING_PAGES: ReadonlySet<string> = new Set(['live', 'embed', 'showroom'])
/** Parameters that tell a page to do something once: the page is remembered, the instruction is not. */
const ONE_TIME_PARAMS: ReadonlySet<string> = new Set(['unlockNode', 'returnTo'])

/** Words that make a parameter a credential wherever they appear in its name. */
const SECRET_ANYWHERE = /token|secret|passw|passphrase|credential|signature|nonce|jwt|otp|authorization/i
/** Words that do so only as a word of their own (`apiKey`, `auth_code`), so `keyboard` or `estate` stay. */
const SECRET_WORDS: ReadonlySet<string> = new Set(['code', 'key', 'state', 'pin', 'sig', 'ticket', 'session', 'sid', 'challenge', 'verifier', 'grant', 'auth', 'pwd', 'pass'])

/** Whether a parameter name reads as a credential or a one-time code. */
export function isCredentialName(name: string): boolean {
  if (SECRET_ANYWHERE.test(name)) return true
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .some((word) => SECRET_WORDS.has(word.toLowerCase()))
}

/** A signed token, or a keychain reference. */
const isKnownCredential = (value: string): boolean => /^eyJ[\w-]+\./.test(value) || value.startsWith('secret://')
const isLongOpaqueRun = (value: string): boolean => /^[\w+/=-]{64,}$/.test(value)

/** A value that is a credential by its look: a signed token, a keychain reference, one long opaque run, or a URL with a query of its own. */
function isCredentialValue(value: string): boolean {
  return isKnownCredential(value) || isLongOpaqueRun(value) || value.includes('?') || value.includes('#')
}

/** The search part of a path without the parameters that look like credentials; `''` when none is left. */
export function safeSearch(search: string): string {
  const kept = search
    .replace(/^\?/, '')
    .split('&')
    .filter((pair) => {
      // `URLSearchParams` reads a malformed escape instead of throwing on it.
      const [entry] = [...new URLSearchParams(pair)]
      return entry !== undefined && entry[0] !== '' && !ONE_TIME_PARAMS.has(entry[0]) && !isCredentialName(entry[0]) && !isCredentialValue(entry[1])
    })
  return kept.length === 0 ? '' : `?${kept.join('&')}`
}

/** The path without its query and fragment: the only part of a page's address a log line may carry. */
export function pathnameOf(path: string): string {
  return path.split(/[?#]/, 1)[0] ?? ''
}

const trimSlash = (pathname: string): string => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname)

/** Whether two hub paths name the same page, whatever their query. */
export function isSamePage(a: string, b: string): boolean {
  return trimSlash(pathnameOf(a)) === trimSlash(pathnameOf(b))
}

export type FramePlaceVerdict =
  /** A page worth coming back to. */
  | { readonly kind: 'page'; readonly path: string }
  /** The app's own start: nothing to remember, and what was remembered is over. */
  | { readonly kind: 'root' }
  /** The hub refused the page to this person. */
  | { readonly kind: 'denied' }
  /** Not a place to come back to (a sign-in page, one that plays by itself, another app's page, not a hub path). */
  | { readonly kind: 'refused' }

const REFUSED: FramePlaceVerdict = { kind: 'refused' }

/** What a path reported by (or stored for) the app served at `mount` is. */
export function framePlaceOf(path: string, mount: string): FramePlaceVerdict {
  if (!isSameOriginNext(path)) return REFUSED
  const pathname = pathnameOf(path)
  const first = (pathname.split('/')[1] ?? '').toLowerCase()
  if (first === REFUSAL_PAGE) return { kind: 'denied' }
  if (AUTH_PAGES.has(first) || PLAYING_PAGES.has(first)) return REFUSED
  const root = trimSlash(mount)
  if (root !== '/' && trimSlash(pathname) !== root && !pathname.startsWith(`${root}/`)) return REFUSED
  const search = safeSearch(path.split('#', 1)[0]?.slice(pathname.length) ?? '')
  if (search === '' && trimSlash(pathname) === root) return { kind: 'root' }
  return { kind: 'page', path: `${pathname}${search}` }
}

// ── Native apps ──────────────────────────────────────────────────────────────────────────────────

/** A text of a screen's params that carries a credential: a signed token, a keychain reference, or a URL with one in its query, fragment or address. */
function carriesCredential(text: string): boolean {
  if (isKnownCredential(text) || /^[a-z][\w+.-]*:\/\/[^/?#]*@/i.test(text)) return true
  return [...text.matchAll(/[?&#]([^=&#?\s]+)=/g)].some(([, name]) => name !== undefined && isCredentialName(name))
}

/** What reads as a credential in the JSON an app hands over. */
interface CredentialRules {
  readonly member: (name: string) => boolean
  readonly text: (text: string) => boolean
}

/** A screen's params: the host does not know what they are, so a doubtful name is enough. */
const SCREEN_PARAMS: CredentialRules = { member: isCredentialName, text: carriesCredential }

/** A copy of `value` when it is plain JSON within the depth allowed and holds no credential, else `undefined`. */
function plainJson(value: unknown, depth: number, rules: CredentialRules): unknown {
  if (typeof value === 'string') return rules.text(value) ? undefined : value
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'object' || depth <= 0) return undefined
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => plainJson(item, depth - 1, rules))
    return items.includes(undefined) ? undefined : items
  }
  return plainRecord(value, depth, rules)
}

/** A plain object with only plain values; an absent (`undefined`) member is left out, any other foreign one refuses the whole. */
function plainRecord(value: object, depth: number, rules: CredentialRules): object | undefined {
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return undefined
  const entries: [string, unknown][] = []
  for (const [key, member] of Object.entries(value)) {
    if (member === undefined) continue
    const copy = plainJson(member, depth - 1, rules)
    if (copy === undefined || rules.member(key)) return undefined
    entries.push([key, copy])
  }
  return Object.fromEntries(entries)
}

function storableRoute(route: NavigationStateLike['routes'][number], playing: ReadonlySet<string>, depth: number): StoredRoute | undefined {
  if (playing.has(route.name)) return undefined
  const params = route.params === undefined ? undefined : plainRecord(route.params, MAX_DEPTH, SCREEN_PARAMS)
  // Without a param it was given, a screen is not the screen the person left.
  if (route.params !== undefined && params === undefined) return undefined
  const nested = route.state === undefined ? undefined : storableRoutes(route.state, playing, depth - 1)
  return {
    name: route.name,
    ...(route.key === undefined ? {} : { key: route.key }),
    ...(params === undefined ? {} : { params }),
    ...(nested === undefined ? {} : { state: nested }),
  }
}

function storableRoutes(state: NavigationStateLike, playing: ReadonlySet<string>, depth: number): StoredState | undefined {
  if (depth <= 0) return undefined
  const focus = state.index ?? state.routes.length - 1
  const routes: StoredRoute[] = []
  let index = 0
  state.routes.forEach((route, at) => {
    const kept = storableRoute(route, playing, depth)
    if (kept === undefined) return
    routes.push(kept)
    if (at <= focus) index = routes.length - 1
  })
  return routes.length === 0 ? undefined : { index, routes }
}

/** The part of a navigation state that may be written to disk; `undefined` when nothing of it may. */
export function storableNavState(state: NavigationStateLike, playing: ReadonlySet<string>): StoredState | undefined {
  const kept = storableRoutes(state, playing, MAX_DEPTH)
  return kept !== undefined && JSON.stringify(kept).length <= MAX_NAV_STATE_LENGTH ? kept : undefined
}

/** A stored value read back as a navigation state, or `undefined` when it is not one. */
export function parseNavState(raw: unknown, depth = MAX_DEPTH): StoredState | undefined {
  if (depth <= 0 || !isRecord(raw) || !Array.isArray(raw.routes) || raw.routes.length === 0) return undefined
  const { index } = raw
  if (index !== undefined && !(typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < raw.routes.length)) return undefined
  const routes: StoredRoute[] = []
  for (const route of raw.routes) {
    if (!isRecord(route) || typeof route.name !== 'string' || route.name === '') return undefined
    if (route.key !== undefined && typeof route.key !== 'string') return undefined
    if (route.params !== undefined && !isRecord(route.params)) return undefined
    const nested = route.state === undefined ? undefined : parseNavState(route.state, depth - 1)
    if (route.state !== undefined && nested === undefined) return undefined
    routes.push({
      name: route.name,
      ...(route.key === undefined ? {} : { key: route.key }),
      ...(route.params === undefined ? {} : { params: route.params }),
      ...(nested === undefined ? {} : { state: nested }),
    })
  }
  return { ...(index === undefined ? {} : { index }), routes }
}

/** Whether a text may be kept as the id of a section. */
export function isSectionId(id: string): boolean {
  return id !== '' && id.length <= MAX_SECTION_ID_LENGTH
}

/** Words that plainly name a secret; `key`, `state` or `session` alone do not: apps have node keys and session numbers. */
const PLAIN_SECRET_WORDS: ReadonlySet<string> = new Set([
  'password', 'passwd', 'passphrase', 'passcode', 'pwd', 'pin', 'secret', 'token', 'credential', 'authorization', 'bearer', 'cookie', 'jwt', 'otp', 'totp', 'nonce', 'signature',
  'apikey', 'accesskey', 'privatekey', 'secretkey', 'authcode', 'authtoken', 'accesstoken', 'refreshtoken',
])

/** Whether a name plainly says that what it holds is a secret, by its whole words (`apiKey`, `client_secret`). */
function namesSecret(name: string): boolean {
  const words = name
    .replace(/([a-z0-9])([A-Z])|([A-Z])(?=[A-Z][a-z])/g, '$1$3 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((word) => word.replace(/s$/, ''))
  return words.some((word, at) => PLAIN_SECRET_WORDS.has(word) || PLAIN_SECRET_WORDS.has(`${word}${words[at + 1] ?? ''}`))
}

/** How the tokens of well-known services begin. */
const TOKEN_PREFIX = /^(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|npm_\w{30,}|xox[abeprs]-[\w-]{10,}|sk-(?:ant|proj|svcacct)-[\w-]{16,}|sk-[A-Za-z0-9]{32,}|[rs]k_(?:live|test)_\w{16,}|AIza[\w-]{30,}|A[KS]IA[0-9A-Z]{16}$)/

/**
 * A text of a place an app names itself that looks like a credential. Its ids are its own and stay: a uuid, a hexadecimal
 * id of up to 64 characters, a long number, an address with `#` or `?`.
 */
function looksLikeCredential(text: string): boolean {
  if (carriesCredential(text) || TOKEN_PREFIX.test(text) || /\bbearer\s+[\w.~+/=-]{8,}/i.test(text)) return true
  if (isLongOpaqueRun(text) && !/^[0-9a-f]{64}$/i.test(text)) return true
  // `password=…`, `Authorization: …`
  return [...text.matchAll(/(?:^|[^\w.-])([\w.-]+)(?:=|:\s)/g)].some(([, name]) => name !== undefined && namesSecret(name))
}

/** A place an app names itself holds the app's own ids: judged by what a value looks like, and only by a plain name. */
const OWN_PLACES: CredentialRules = { member: namesSecret, text: looksLikeCredential }

/**
 * What an app put under `name`, when it may be written: plain JSON with no credential in it, short. The answer is a copy.
 * It judges what an app hands over and what is read back, so it answers `null` to anything, and never throws.
 */
export function storableKitPlace(name: string, value: unknown): { readonly value: unknown } | null {
  if (name === '' || name.length > MAX_KIT_PLACE_NAME_LENGTH || namesSecret(name)) return null
  try {
    const copy = plainJson(value, MAX_DEPTH, OWN_PLACES)
    if (copy === undefined || copy === null) return null
    return JSON.stringify(copy).length <= MAX_KIT_PLACE_LENGTH ? { value: copy } : null
  } catch {
    // A getter of the app's threw.
    return null
  }
}

export const kitPlaceId = (addonId: string, appId: string, name: string): string => `${addonId}|${appId}|${name}`

/** The app and the name a {@link kitPlaceId} was made of; `null` when it is not one. */
function kitPlaceOf(id: string): { readonly app: string; readonly name: string } | null {
  const [addonId, appId, ...name] = id.split('|')
  return addonId === undefined || appId === undefined || name.length === 0 ? null : { app: `${addonId}|${appId}`, name: name.join('|') }
}

// ── The document ─────────────────────────────────────────────────────────────────────────────────

interface PlaceUse {
  /** Openings on this place that have not been seen to work, in a row. */
  readonly tries: number
  /** When it was last written, for the bound. */
  readonly at: number
}

/** A place that is one text: the hub path of a framed app, or the id of a native app's section. */
export interface TextPlaceEntry extends PlaceUse {
  readonly path: string
}

export interface NavPlaceEntry extends PlaceUse {
  readonly state: StoredState | undefined
  /** Names of the routes that said they must not come back by themselves, in the version `build` of the app. */
  readonly playing: readonly string[]
  readonly build: string
}

/** A place an app keeps under a name of its own. */
export interface KitPlaceEntry extends PlaceUse {
  readonly value: unknown
}

export interface PlacesDoc {
  readonly frames: Readonly<Record<string, TextPlaceEntry>>
  readonly navs: Readonly<Record<string, NavPlaceEntry>>
  readonly sections: Readonly<Record<string, TextPlaceEntry>>
  /** By {@link kitPlaceId}. */
  readonly places: Readonly<Record<string, KitPlaceEntry>>
}

export const NO_PLACES: PlacesDoc = Object.freeze({ frames: Object.freeze({}), navs: Object.freeze({}), sections: Object.freeze({}), places: Object.freeze({}) })

/** The newest {@link MAX_PLACES} entries. */
export function boundPlaces<T extends PlaceUse>(places: Readonly<Record<string, T>>, max: number = MAX_PLACES): Readonly<Record<string, T>> {
  const entries = Object.entries(places)
  if (entries.length <= max) return places
  return Object.fromEntries(entries.sort(([, a], [, b]) => b.at - a.at).slice(0, max))
}

/** Each app's newest names, so one that uses many costs the others nothing, and a bound over all of them. */
export function boundKitPlaces<T extends PlaceUse>(places: Readonly<Record<string, T>>): Readonly<Record<string, T>> {
  const apps = new Set(Object.keys(places).map((id) => kitPlaceOf(id)?.app))
  const kept = [...apps].flatMap((app) => Object.entries(boundPlaces(Object.fromEntries(Object.entries(places).filter(([id]) => kitPlaceOf(id)?.app === app)), MAX_KIT_PLACES_PER_APP)))
  return boundPlaces(Object.fromEntries(kept), MAX_KIT_PLACES)
}

const count = (raw: unknown): number => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 0)

function parseEntries<T extends PlaceUse>(raw: unknown, parse: (entry: Record<string, unknown>, use: PlaceUse, id: string) => T | null, bound: (entries: Readonly<Record<string, T>>) => Readonly<Record<string, T>> = boundPlaces): Readonly<Record<string, T>> {
  if (!isRecord(raw)) return {}
  const out: [string, T][] = []
  for (const [app, entry] of Object.entries(raw)) {
    const parsed = isRecord(entry) ? parse(entry, { tries: count(entry.tries), at: count(entry.at) }, app) : null
    if (parsed !== null) out.push([app, parsed])
  }
  return bound(Object.fromEntries(out))
}

/** Whose document this is; `null` for none, or a damaged one. */
export function placesOwner(raw: string | null): string | null {
  if (raw === null) return null
  try {
    const data: unknown = JSON.parse(raw)
    return isRecord(data) && typeof data.userId === 'string' ? data.userId : null
  } catch {
    return null
  }
}

/** The document `userId` left on this device; empty when it is somebody else's, damaged or absent. */
export function parsePlaces(raw: string | null, userId: string): PlacesDoc {
  if (raw === null) return NO_PLACES
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return NO_PLACES
  }
  if (!isRecord(data) || data.userId !== userId) return NO_PLACES
  return {
    frames: parseEntries<TextPlaceEntry>(data.frames, (entry, use) => (typeof entry.path === 'string' && isSameOriginNext(entry.path) ? { ...use, path: entry.path } : null)),
    sections: parseEntries<TextPlaceEntry>(data.sections, (entry, use) => (typeof entry.path === 'string' && isSectionId(entry.path) ? { ...use, path: entry.path } : null)),
    navs: parseEntries<NavPlaceEntry>(data.navs, (entry, use) => {
      const playing = Array.isArray(entry.playing) ? entry.playing.filter((name): name is string => typeof name === 'string').slice(-MAX_PLAYING_NAMES) : []
      const state = parseNavState(entry.state)
      return state === undefined && playing.length === 0 ? null : { ...use, state, playing, build: typeof entry.build === 'string' ? entry.build : '' }
    }),
    places: parseEntries<KitPlaceEntry>(
      data.places,
      (entry, use, id) => {
        const place = storableKitPlace(kitPlaceOf(id)?.name ?? '', entry.value)
        return place === null ? null : { ...use, value: place.value }
      },
      boundKitPlaces,
    ),
  }
}

export function serializePlaces(doc: PlacesDoc, userId: string): string {
  return JSON.stringify({ userId, frames: doc.frames, navs: doc.navs, sections: doc.sections, places: doc.places })
}
