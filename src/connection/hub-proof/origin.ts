/**
 * The origin of a saved hub address, spelled exactly as `URL.origin` spells it.
 *
 * The hub signs that spelling, byte for byte, so it may not depend on the engine: this reads the address with its own
 * code and never with `URL`. It answers for the plain ways to write an address and refuses the rest (user info, an
 * IPv4 address in short or hexadecimal form, a name outside ASCII): what it does answer is what `URL` answers.
 */
export type HubOriginRefusal = 'not-an-address' | 'scheme' | 'user-info' | 'host' | 'port'

export type HubOriginResult =
  | { readonly ok: true; readonly origin: string }
  | { readonly ok: false; readonly reason: HubOriginRefusal }

const DEFAULT_PORTS: ReadonlyMap<string, number> = new Map([
  ['http', 80],
  ['https', 443],
])
const MAX_PORT = 65_535
const MAX_NAME_LENGTH = 253
const IPV6_GROUPS = 8

const ADDRESS = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i
/** A bracketed or a plain host, then whatever follows its first colon. */
const AUTHORITY = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/s
const LABEL = /^[a-z0-9_-]{1,63}$/
/** `URL` reads a name whose last label looks like a number as an IPv4 address. */
const NUMERIC_LABEL = /^(\d+|0x[0-9a-f]*)$/
const OCTET = /^(0|[1-9]\d{0,2})$/
const GROUP = /^[0-9a-f]{1,4}$/

/** What `URL` trims: the space and the control characters below it. `String.trim` takes others and leaves some of these. */
function trimAsUrl(text: string): string {
  let start = 0
  let end = text.length
  while (start < end && text.charCodeAt(start) <= 0x20) start += 1
  while (end > start && text.charCodeAt(end - 1) <= 0x20) end -= 1
  return text.slice(start, end)
}

const refused = (reason: HubOriginRefusal): HubOriginResult => ({ ok: false, reason })

function ipv4Octets(text: string): readonly number[] | null {
  const parts = text.split('.')
  if (parts.length !== 4 || !parts.every((part) => OCTET.test(part))) return null
  const octets = parts.map(Number)
  return octets.every((octet) => octet <= 255) ? octets : null
}

/** The groups of one side of `::`; an IPv4 address may close the last side and counts as two. */
function ipv6Side(text: string, isLast: boolean): readonly number[] | null {
  if (text === '') return []
  const parts = text.split(':')
  const groups: number[] = []
  for (const [index, part] of parts.entries()) {
    if (GROUP.test(part)) {
      groups.push(Number.parseInt(part, 16))
      continue
    }
    const octets = isLast && index === parts.length - 1 ? ipv4Octets(part) : null
    if (octets === null) return null
    const [a = 0, b = 0, c = 0, d = 0] = octets
    groups.push(a * 256 + b, c * 256 + d)
  }
  return groups
}

function ipv6Groups(text: string): readonly number[] | null {
  const sides = text.split('::')
  if (sides.length > 2) return null
  const [left = '', right] = sides
  const head = ipv6Side(left, right === undefined)
  const tail = right === undefined ? [] : ipv6Side(right, true)
  if (head === null || tail === null) return null
  const missing = IPV6_GROUPS - head.length - tail.length
  if (right === undefined ? missing !== 0 : missing < 1) return null
  return [...head, ...Array.from({ length: missing }, () => 0), ...tail]
}

/** The first of the longest runs of two or more zero groups: the one that `::` stands for. */
function longestZeroRun(groups: readonly number[]): { readonly start: number; readonly length: number } | null {
  let best = { start: 0, length: 1 }
  let length = 0
  groups.forEach((group, index) => {
    length = group === 0 ? length + 1 : 0
    if (length > best.length) best = { start: index - length + 1, length }
  })
  return best.length > 1 ? best : null
}

function writeIpv6(groups: readonly number[]): string {
  const hex = (part: readonly number[]): string => part.map((group) => group.toString(16)).join(':')
  const run = longestZeroRun(groups)
  if (run === null) return hex(groups)
  return `${hex(groups.slice(0, run.start))}::${hex(groups.slice(run.start + run.length))}`
}

/** The host as `URL` writes it, or `null`. `raw` is already in lower case. */
function hostOf(raw: string): string | null {
  if (raw.startsWith('[')) {
    const groups = ipv6Groups(raw.slice(1, -1))
    return groups === null ? null : `[${writeIpv6(groups)}]`
  }
  const name = raw.endsWith('.') ? raw.slice(0, -1) : raw
  const labels = name.split('.')
  if (name.length > MAX_NAME_LENGTH || !labels.every((label) => LABEL.test(label))) return null
  if (!NUMERIC_LABEL.test(labels.at(-1) ?? '')) return raw
  return ipv4Octets(name) === null ? null : name
}

/** The port to write: `''` for the scheme's own one, `null` when it is not a port. */
function portSuffix(raw: string | undefined, scheme: string): string | null {
  if (raw === undefined || raw === '') return ''
  if (!/^\d+$/.test(raw)) return null
  const port = Number(raw)
  if (port > MAX_PORT) return null
  return port === DEFAULT_PORTS.get(scheme) ? '' : `:${port}`
}

export function hubOrigin(address: string): HubOriginResult {
  const [, rawScheme, authority] = ADDRESS.exec(trimAsUrl(address)) ?? []
  if (rawScheme === undefined || authority === undefined) return refused('not-an-address')
  const scheme = rawScheme.toLowerCase()
  if (!DEFAULT_PORTS.has(scheme)) return refused('scheme')
  // A backslash ends the authority for `URL`, so what follows it is not user info.
  if (authority.includes('\\')) return refused('host')
  if (authority.includes('@')) return refused('user-info')
  const [, rawHost, rawPort] = AUTHORITY.exec(authority) ?? []
  const host = rawHost === undefined ? null : hostOf(rawHost.toLowerCase())
  if (host === null) return refused('host')
  const port = portSuffix(rawPort, scheme)
  return port === null ? refused('port') : { ok: true, origin: `${scheme}://${host}${port}` }
}
