/**
 * hub-reach — the picked hub's announced addresses, tried in priority order
 * through the connection race's prober (#811). The iOS app has no trust for the
 * hub's self-signed CA, so its https LAN fails and the http :4480 twin must win.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import type { CandidateProbeDeps } from '../candidate-probe.js'
import { parseHubService, type DiscoveredHub, type MdnsService } from '../hub-discovery-model.js'
import { announcedHttpTwin, chooseHubUrl } from '../hub-reach.js'

const HTTPS = 'https://192.0.2.9:4443'
const HTTP = 'http://192.0.2.9:4480'
const PUBLIC = 'https://hub.example.com'

const mdns: MdnsService = {
  name: 'Home hub',
  host: 'hub.local.',
  port: 4443,
  addresses: ['192.0.2.9'],
  txt: { role: 'hub', hubId: 'hub-0123456789abcdef', url: HTTPS, httpUrl: HTTP, publicUrl: PUBLIC },
}
const hub = (): DiscoveredHub => {
  const parsed = parseHubService(mdns)
  if (parsed === null) throw new Error('fixture must parse')
  return parsed
}

/** Only the listed origins answer; everything else fails like an untrusted TLS (-1202). */
function answering(...up: string[]): CandidateProbeDeps {
  return {
    now: () => 0,
    fetchImpl: async (url) => {
      if (up.some((u) => url.startsWith(u))) return { status: 200 }
      throw new Error('Network request failed')
    },
  }
}

describe('chooseHubUrl', () => {
  it('prefers the https LAN address when the phone trusts it', async () => {
    expect(await chooseHubUrl(hub(), null, answering(HTTPS, HTTP, PUBLIC))).toBe(HTTPS)
  })

  it('falls through to the http twin when the https LAN is untrusted', async () => {
    expect(await chooseHubUrl(hub(), null, answering(HTTP, PUBLIC))).toBe(HTTP)
  })

  it('reaches the public address when the LAN is away', async () => {
    expect(await chooseHubUrl(hub(), null, answering(PUBLIC))).toBe(PUBLIC)
  })

  it('never offers plain http to an https page', async () => {
    expect(await chooseHubUrl(hub(), 'https:', answering(HTTP, PUBLIC))).toBe(PUBLIC)
  })

  it('keeps the https url when nothing answers, so sign-in reports the real failure', async () => {
    expect(await chooseHubUrl(hub(), null, answering())).toBe(HTTPS)
  })
})

describe('announcedHttpTwin', () => {
  it('maps a typed https LAN address to the same discovered hub\'s http twin', () => {
    expect(announcedHttpTwin(`${HTTPS}/`, [hub()], null)).toBe(HTTP)
  })

  it('needs a hub that was found with a hub id, and an https address', () => {
    expect(announcedHttpTwin('https://192.0.2.77:4443', [hub()], null)).toBeNull()
    expect(announcedHttpTwin(HTTP, [hub()], null)).toBeNull()
    expect(announcedHttpTwin(HTTPS, [{ ...hub(), hubId: null }], null)).toBeNull()
    expect(announcedHttpTwin(HTTPS, [hub()], 'https:')).toBeNull()
  })
})

describe('LoginScreen wiring', () => {
  it('resolves a picked hub and falls back to the twin on a typed address', () => {
    const source = readFileSync('src/screens/LoginScreen.tsx', 'utf8')
    expect(source).toContain('chooseHubUrl(')
    expect(source).toContain('announcedHttpTwin(')
  })
})
