/** Does the way in that a hub reports fit the address the app dialled? */
import type { HubProofVia } from './wire.js'

type AddressZone = 'home' | 'mesh' | 'public'

const FITTING: Readonly<Record<AddressZone, readonly HubProofVia[]>> = {
  home: ['lan'],
  mesh: ['lan', 'vpn'],
  public: ['lan', 'vpn', 'proxy', 'other'],
}

const ORIGIN = /^(https?):\/\/(\[[^\]]+\]|[^:]+)/
const IPV4 = /^\d+\.\d+\.\d+\.\d+$/
const HOME_NAME = /\.(local|lan|home\.arpa|internal|localdomain)$/
const MESH_IPV6 = '[fd7a:115c:a1e0:'
/** 2000::/3, the addresses of the internet. */
const PUBLIC_IPV6 = /^\[[23][0-9a-f]{3}:/

function ipv4Zone(host: string): AddressZone {
  const [a = 0, b = 0] = host.split('.').map(Number)
  if (a === 100 && b >= 64 && b < 128) return 'mesh'
  if (a === 10 || a === 127) return 'home'
  if (a === 172 && b >= 16 && b < 32) return 'home'
  return (a === 192 && b === 168) || (a === 169 && b === 254) ? 'home' : 'public'
}

function hostZone(host: string, scheme: string): AddressZone {
  if (host.startsWith(MESH_IPV6)) return 'mesh'
  if (host.startsWith('[')) return PUBLIC_IPV6.test(host) ? 'public' : 'home'
  if (IPV4.test(host)) return ipv4Zone(host)
  const name = host.replace(/\.$/, '')
  if (!name.includes('.') || HOME_NAME.test(name)) return 'home'
  return scheme === 'http' && name.endsWith('.ts.net') ? 'mesh' : 'public'
}

/** `origin` is in its one spelling (`hubOrigin`). */
export function wayInFits(origin: string, via: HubProofVia): boolean {
  const [, scheme, host] = ORIGIN.exec(origin) ?? []
  if (scheme === undefined || host === undefined) return false
  const zone = hostZone(host, scheme)
  // Over plain http only the home and the mesh have an answer.
  return FITTING[zone === 'public' && scheme === 'http' ? 'home' : zone].includes(via)
}
