/** A report as its own request (planning#1317): where the token may go, how long it may take, and what each answer means. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackgroundRenewal } from '../../auth/background-renewal.js'
import type { DiscoveredEndpoint } from '../../connection/endpoint-discovery.js'
import { createDirectReports, httpsAddresses, STRETCH_MS, type DirectHub, type DirectAttempt, type HubAddress } from '../direct-report.js'
import type { ReportInput, ReportResult } from '../hub-calls.js'

vi.mock('../../lib/logger.js', () => ({ flushLogFile: async () => undefined, log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const START = 1_800_000_000_000
const LAN = 'https://lan.hub.test'
const PUBLIC = 'https://public.hub.test'
const SAVED = 'https://saved.hub.test'
const input: ReportInput = { deviceId: 7, installationId: 'inst', at: 1, locations: [{ latitude: 10.123456, longitude: 20.654321, fixAt: 1 }] }

const jwt = (name: string, expiresInMs = 7_200_000): string =>
  `h.${Buffer.from(JSON.stringify({ userId: 'u', name, exp: Math.floor((START + expiresInMs) / 1000) })).toString('base64')}.s`
const TOKEN = jwt('secret-one')
const NEXT = jwt('secret-two')

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })
const accepted = async (): Promise<Response> => json({ result: { data: { json: { accepted: true } } } })
const refusal = (status: number, code: string, domain?: string): Response =>
  json({ error: { json: { message: 'no', data: { code, ...(domain === undefined ? {} : { i18n: { code: domain } }) } } } }, status)
const identity = async (): Promise<Response> => json({ productVersion: '1', serverVersion: '1' })
const never = (): Promise<Response> => new Promise(() => undefined)

const world = {
  addresses: [] as HubAddress[],
  /** Reading them from the disk takes this long. */
  reading: Promise.resolve(),
  token: null as string | null,
  renewal: (async () => ({ status: 'renewed', token: NEXT })) as () => Promise<BackgroundRenewal>,
  renewals: [] as string[],
  probe: new Map<string, () => Promise<Response>>(),
  report: new Map<string, () => Promise<Response>>(),
  posts: [] as { url: string; bearer: string }[],
  asked: [] as { url: string; bearer: string | null }[],
  attempts: [] as DirectAttempt[],
  /** What answered as a hub in an earlier stretch. */
  proven: new Set<string>(),
  provenReadable: true,
}

const reports = createDirectReports({
  now: () => Date.now(),
  addresses: async () => {
    await world.reading
    return world.addresses
  },
  token: async () => world.token,
  renew: async (_serverId, request) => {
    world.renewals.push(request.serverUrl)
    return world.renewal()
  },
  fetchFn: async (url, init) => {
    const { origin } = new URL(url)
    const bearer = new Headers(init?.headers).get('authorization')
    world.asked.push({ url, bearer })
    if (/\/(api\/release-identity|health)$/.test(url)) return (world.probe.get(origin) ?? identity)()
    world.posts.push({ url: origin, bearer: bearer ?? '' })
    return (world.report.get(origin) ?? accepted)()
  },
  proven: {
    keepOnly: async (_serverId, urls) => void (world.proven = new Set([...world.proven].filter((url) => urls.includes(url)))),
    note: async (_serverId, url, wanted) => void (wanted() && world.proven.add(url)),
    has: async (_serverId, url) => {
      if (!world.provenReadable) throw new Error('locked')
      return world.proven.has(url)
    },
  },
  log: (attempt) => void world.attempts.push(attempt),
})

/** The machine's own turn: reading an answer's body takes some, and the fake clock gives none. */
const turn = globalThis.setImmediate
/** `ms` of the phone's time, in steps the network of the test can follow. */
async function pass(ms: number): Promise<void> {
  const steps = 25
  for (let i = 0; i < steps; i += 1) {
    await vi.advanceTimersByTimeAsync(ms / steps)
    await new Promise<void>((resolve) => void turn(resolve))
  }
}

async function send(startedAt = Date.now()): Promise<ReportResult> {
  const hub = await reports.open('hub-a', startedAt)
  if (hub === null) throw new Error('no https address')
  const answer = hub.report(input)
  await pass(2 * STRETCH_MS)
  return answer
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  world.addresses = [{ url: PUBLIC, kind: 'public' }, { url: LAN, kind: 'lan-ipv4' }]
  world.token = TOKEN
  world.reading = Promise.resolve()
  world.renewal = async () => ({ status: 'renewed', token: NEXT })
  world.renewals = []
  world.probe = new Map()
  world.report = new Map()
  world.posts = []
  world.asked = []
  world.attempts = []
  world.proven = new Set()
  world.provenReadable = true
})
afterEach(() => void vi.useRealTimers())

const endpoint = (baseUrl: string, kind: DiscoveredEndpoint['kind']): DiscoveredEndpoint => ({
  label: '', baseUrl, kind, interfaceKind: 'lan', plausible: true, plausibleReason: '', priority: 0,
})

describe('the addresses', () => {
  it('https only, each once, the public ones first, never this phone itself', () => {
    const known = [endpoint(LAN, 'lan-ipv4'), endpoint('http://192.0.2.1:8080', 'lan-ipv4'), endpoint('https://localhost', 'loopback'), endpoint(PUBLIC, 'public'), endpoint(SAVED, 'public')]
    expect(httpsAddresses(known, SAVED).map((a) => a.url)).toEqual([PUBLIC, SAVED, LAN])
  })

  it('a hub known only by http is not reported to from here', async () => {
    expect(httpsAddresses([endpoint('http://192.0.2.1:8080', 'lan-ipv4')], 'http://hub.test')).toEqual([])
    world.addresses = []
    expect(await reports.open('hub-a', START)).toBeNull()
    expect(world.asked).toEqual([])
  })
})

describe('the token goes only to an address that answered as the hub', () => {
  it.each([
    ['another device answers there', async () => json({ hello: 1 })],
    ['a web page answers there', async () => new Response('<html>')],
    ['it refuses', async () => new Response(null, { status: 401 })],
    ['a redirect ends the request', async () => Promise.reject(new Error('redirect'))],
    ['nobody answers', never],
  ])('%s: neither the token nor the position is sent', async (_name, probe) => {
    world.probe.set(PUBLIC, probe)
    world.probe.set(LAN, probe)
    expect(await send()).toMatchObject({ ok: false, reason: 'unreachable' })
    expect(world.posts).toEqual([])
    expect(world.asked.every((call) => call.bearer === null)).toBe(true)
    expect(world.attempts).toMatchObject([{ outcome: expect.stringMatching(/no-address|no-time/), sends: 0 }])
  })

  it('a dead address does not hold up the one that answers', async () => {
    world.probe.set(PUBLIC, never)
    const hub = await reports.open('hub-a', START)
    const answer = hub?.report(input)
    await pass(5)
    expect(await answer).toMatchObject({ ok: true })
    expect(world.posts.map((post) => post.url)).toEqual([LAN])
  })
})

describe('what an answer means', () => {
  it.each<[string, () => Promise<Response>, ReportResult | object]>([
    ['accepted', accepted, { ok: true, value: { accepted: true } }],
    ['too soon', async () => json({ result: { data: { json: { accepted: false, reason: 'too-soon' } } } }), { ok: true, value: { accepted: false, reason: 'too-soon' } }],
    ['a reason this app does not know', async () => json({ result: { data: { json: { accepted: false, reason: 'trail-not-recorded' } } } }), { ok: true, value: { accepted: false, reason: 'trail-not-recorded' } }],
    ['an answer without a verdict', async () => json({ result: { data: { json: {} } } }), { ok: false, reason: 'rejected' }],
    ['malformed, in the hub’s own words', async () => refusal(400, 'BAD_REQUEST'), { ok: false, reason: 'invalid' }],
    ['another person', async () => refusal(500, 'INTERNAL_SERVER_ERROR', 'personal-device.not-owner'), { ok: false, reason: 'not-mine' }],
    ['another installation', async () => refusal(403, 'FORBIDDEN', 'personal-device.installation-mismatch'), { ok: false, reason: 'not-mine' }],
    ['a restarting hub', async () => refusal(500, 'INTERNAL_SERVER_ERROR', 'personal-device.not-found'), { ok: false, reason: 'rejected' }],
  ])('%s: settled at the first address', async (_name, answer, result) => {
    world.report.set(PUBLIC, answer)
    world.report.set(LAN, answer)
    expect(await send()).toMatchObject(result)
    expect(world.posts).toHaveLength(1)
  })

  it.each<[string, () => Promise<Response>]>([
    ['a sign-in page with 200', async () => new Response('<html>')],
    ['a 400 that is not the hub’s', async () => new Response('bad', { status: 400 })],
    ['a dead tunnel', async () => new Response('bad gateway', { status: 502 })],
    ['a redirect', async () => Promise.reject(new Error('redirect'))],
  ])('%s is no answer: the other address is tried, and alone it keeps every position', async (_name, answer) => {
    world.probe.set(LAN, () => new Promise((resolve) => setTimeout(() => void identity().then(resolve), 100)))
    world.report.set(PUBLIC, answer)
    expect(await send()).toEqual({ ok: true, value: { accepted: true } })
    expect(world.posts.map((post) => post.url)).toEqual([PUBLIC, LAN])
    world.report.set(LAN, answer)
    expect(await send()).toMatchObject({ ok: false, reason: 'unreachable' })
  })
})

describe('the session', () => {
  it('an expired token is renewed first, at a proven address, and never sent', async () => {
    world.token = jwt('secret-old', -1000)
    world.probe.set(PUBLIC, async () => new Response(null, { status: 500 }))
    expect(await send()).toMatchObject({ ok: true })
    expect(world.renewals).toEqual([LAN])
    expect(world.posts).toEqual([{ url: LAN, bearer: `Bearer ${NEXT}` }])
  })

  it('a token the hub refuses is renewed once and the report sent once more', async () => {
    world.report.set(PUBLIC, async () => refusal(401, 'UNAUTHORIZED'))
    expect(await send()).toMatchObject({ ok: false, reason: 'unauthorized' })
    expect(world.renewals).toHaveLength(1)
    expect(world.posts.map((post) => post.bearer)).toEqual([`Bearer ${TOKEN}`, `Bearer ${NEXT}`])
  })

  it('a renewal that would not have the time to end is not started', async () => {
    world.token = jwt('secret-old', -1000)
    expect(await send(START - 4_500)).toMatchObject({ ok: false, reason: 'unreachable' })
    expect(world.renewals).toEqual([])
    expect(world.attempts).toMatchObject([{ outcome: 'no-session', renewal: 'no-time' }])
  })

  it('says when no address answered, and only then', async () => {
    expect(await send()).not.toHaveProperty('noAddress')
    for (const origin of [PUBLIC, LAN]) world.probe.set(origin, never)
    expect(await send()).toMatchObject({ ok: false, noAddress: true })
    expect(world.posts).toHaveLength(1)
  })

  it.each<BackgroundRenewal['status']>(['refused', 'not-now', 'failed'])('a renewal that is "%s": nothing is sent', async (status) => {
    world.token = jwt('secret-old', -1000)
    world.renewal = async () => (status === 'renewed' ? { status, token: NEXT } : { status })
    expect(await send()).toMatchObject({ ok: false })
    expect(world.posts).toEqual([])
    expect(world.attempts).toMatchObject([{ outcome: 'no-session', renewal: status }])
  })

  it('a keychain that cannot be read: nothing is sent and nothing is renewed', async () => {
    world.token = null
    expect(await send()).toMatchObject({ ok: false })
    expect([world.posts, world.renewals]).toEqual([[], []])
  })
})

describe('the time', () => {
  it('everything together ends 8 s after the wake, whatever hangs', async () => {
    world.report.set(PUBLIC, never)
    world.report.set(LAN, never)
    const hub = await reports.open('hub-a', START)
    const settled = vi.fn()
    void hub?.report(input).then(settled)
    await pass(STRETCH_MS - 25)
    await vi.advanceTimersByTimeAsync(24)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalledWith(expect.objectContaining({ ok: false, reason: 'unreachable' }))
    expect(world.attempts).toMatchObject([{ outcome: 'no-time', sends: 2, ms: STRETCH_MS }])
  })

  it('a renewal that hangs does not hold the report', async () => {
    world.token = jwt('secret-old', -1000)
    world.renewal = () => new Promise(() => undefined)
    expect(await send()).toMatchObject({ ok: false, reason: 'unreachable' })
    expect(world.attempts).toMatchObject([{ ms: STRETCH_MS }])
  })

  it('a stretch with hardly any time left is not used', async () => {
    const hub = await reports.open('hub-a', START - 6_500)
    expect(hub?.usable()).toBe(false)
  })
})

describe('the person leaves the hub', () => {
  it('a request under way ends at once, and its late "accepted" is not heard', async () => {
    let answer: (response: Response) => void = () => undefined
    world.report.set(PUBLIC, () => new Promise((resolve) => (answer = resolve)))
    const hub = await reports.open('hub-a', START)
    const result = hub?.report(input)
    await pass(10)
    expect(world.posts).toHaveLength(1)
    reports.stop('hub-a')
    answer(await accepted())
    expect(await result).toMatchObject({ ok: false, reason: 'unreachable' })
    expect(world.attempts).toMatchObject([{ outcome: 'stopped' }])
    expect(hub?.usable()).toBe(false)
    // Not even to the other address.
    await pass(STRETCH_MS)
    expect(world.posts).toHaveLength(1)
  })

  it('before the request left: nothing is sent; another hub’s report goes on', async () => {
    const hub = await reports.open('hub-a', START)
    const other = await reports.open('hub-b', START)
    reports.stop('hub-a')
    expect(await hub?.report(input)).toMatchObject({ ok: false })
    expect(world.posts).toEqual([])
    expect(await other?.report(input)).toMatchObject({ ok: true })
  })
})

describe('a hub that is left while its stretch begins', () => {
  it('during the reading of its addresses: nobody is asked and nothing is sent', async () => {
    let read: () => void = () => undefined
    world.reading = new Promise((resolve) => (read = resolve))
    const opening = reports.open('hub-a', START)
    reports.stop('hub-a')
    read()
    const hub = await opening
    expect(hub?.stopped()).toBe(true)
    expect(await hub?.report(input)).toMatchObject({ ok: false })
    await pass(STRETCH_MS)
    expect(world.asked).toEqual([])
  })

  it('while an address is still being checked: the session is not renewed any more', async () => {
    world.token = jwt('secret-old', -1000)
    let answer: (response: Response) => void = () => undefined
    world.addresses = [{ url: PUBLIC, kind: 'public' }]
    world.probe.set(PUBLIC, () => new Promise((resolve) => (answer = resolve)))
    await reports.open('hub-a', START)
    await pass(10)
    reports.stop('hub-a')
    answer(await identity())
    await pass(50)
    expect(world.renewals).toEqual([])
  })
})

describe('a stretch that follows the one of the wake', () => {
  const FAILED = async (): Promise<BackgroundRenewal> => ({ status: 'failed' })
  async function through(hub: DirectHub | null): Promise<ReportResult | undefined> {
    const answer = hub?.report(input)
    await pass(2 * STRETCH_MS)
    return answer
  }
  beforeEach(() => void (world.token = jwt('secret-old', -1000)))

  it('does not begin a renewal: how long the OS still lets it run is not known', async () => {
    expect(await through(await reports.open('hub-a', START, { followUp: true }))).toMatchObject({ ok: false, reason: 'unreachable' })
    expect(world.renewals).toEqual([])
    expect(world.attempts).toMatchObject([{ outcome: 'no-session', renewal: 'next-wake' }])
  })

  it('nor for a token the hub refused', async () => {
    world.token = TOKEN
    world.report.set(PUBLIC, async () => refusal(401, 'UNAUTHORIZED'))
    await through(await reports.open('hub-a', START, { followUp: true }))
    expect(world.renewals).toEqual([])
  })

  it('a renewal that failed is asked once more at once, in the same stretch', async () => {
    const answers: BackgroundRenewal[] = [{ status: 'failed' }, { status: 'renewed', token: NEXT }]
    world.renewal = async () => answers.shift() ?? { status: 'refused' }
    expect(await through(await reports.open('hub-a', START))).toMatchObject({ ok: true })
    expect(world.renewals).toHaveLength(2)
  })

  it('one that failed with no time left is asked once more by the next stretch, and only once', async () => {
    world.renewal = () => new Promise((resolve) => setTimeout(() => resolve({ status: 'failed' }), 5_000))
    const first = await reports.open('hub-a', START)
    void first?.report(input)
    await pass(10_000)
    expect(world.renewals).toHaveLength(1)
    world.renewal = FAILED
    const second = await reports.open('hub-a', Date.now(), { followUp: true })
    void second?.report(input)
    await pass(1_000)
    expect(world.renewals).toHaveLength(2)
    const third = await reports.open('hub-a', Date.now(), { followUp: true })
    void third?.report(input)
    await pass(1_000)
    expect(world.renewals).toHaveLength(2)
  })

  it('but not once the hub may take the old token for a stolen one', async () => {
    world.renewal = () => new Promise((resolve) => setTimeout(() => resolve({ status: 'failed' }), 5_000))
    void (await reports.open('hub-a', START))?.report(input)
    await pass(26_000)
    await through(await reports.open('hub-a', Date.now(), { followUp: true }))
    expect(world.renewals).toHaveLength(1)
  })
})

describe('the log line', () => {
  it('names the case, without a token, an address or a position', async () => {
    await send()
    world.report.set(PUBLIC, async () => new Response('x', { status: 502 }))
    world.report.set(LAN, async () => refusal(500, 'INTERNAL_SERVER_ERROR', 'personal-device.not-owner'))
    await send()
    expect(world.attempts).toHaveLength(2)
    expect(world.attempts[0]).toEqual({ outcome: 'accepted', route: 'public', addresses: 2, sends: 1, renewal: 'not-needed', ms: expect.any(Number) })
    expect(JSON.stringify(world.attempts)).not.toMatch(/hub\.test|secret|10\.12|20\.65|Bearer|h\.ey/)
  })
})

describe('where an upload may go', () => {
  const nobody = (): void => world.addresses.forEach(({ url }) => world.probe.set(url, never))
  async function target(meanwhile: () => void = () => undefined): Promise<string | null> {
    const hub = await reports.open('hub-a', Date.now())
    if (hub === null) throw new Error('no https address')
    await pass(3_000)
    meanwhile()
    return (await hub.uploadTarget())?.url ?? null
  }

  it('to the best address that answers as a hub now', async () => {
    world.probe.set(PUBLIC, never)
    expect(await target()).toBe(LAN)
  })

  it('nobody answers now: to the public one, only if that very address answered before', async () => {
    nobody()
    expect(await target()).toBeNull()
    world.proven.add(PUBLIC)
    expect(await target()).toBe(PUBLIC)
    world.provenReadable = false
    expect(await target()).toBeNull()
  })

  it('a saved or a local one that does not answer now never gets it, also when it did before', async () => {
    world.addresses = [{ url: SAVED, kind: 'saved' }, { url: LAN, kind: 'lan-ipv4' }]
    nobody()
    expect(await target(() => (world.proven = new Set([SAVED, LAN])))).toBeNull()
  })

  it('what is kept: the public addresses that answered, while the hub has them, and none once the person left', async () => {
    await target()
    expect([...world.proven]).toEqual([PUBLIC])
    world.addresses = [{ url: LAN, kind: 'lan-ipv4' }]
    await target()
    expect([...world.proven]).toEqual([])
    world.addresses = [{ url: PUBLIC, kind: 'public' }]
    let answer: () => void = () => undefined
    world.probe.set(PUBLIC, () => new Promise((resolve) => (answer = () => void identity().then(resolve))))
    await reports.open('hub-a', Date.now())
    reports.stop('hub-a')
    answer()
    await pass(100)
    expect([...world.proven]).toEqual([])
  })
})

describe('a redirect to another origin', () => {
  const servers: Server[] = []
  const listen = (handler: Parameters<typeof createServer>[1]): Promise<string> =>
    new Promise((resolve) => {
      const server = createServer(handler)
      servers.push(server)
      server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`))
    })
  afterEach(() => {
    for (const server of servers.splice(0)) server.close()
  })

  it.each([301, 302, 307, 308])('%i is not followed: the other origin gets neither the token nor the body', async (status) => {
    vi.useRealTimers()
    const { fetchWithoutRedirects } = await import('../direct-hub.js')
    let reached = 0
    const elsewhere = await listen((_req, res) => {
      reached += 1
      res.end('{}')
    })
    const hub = await listen((_req, res) => res.writeHead(status, { location: `${elsewhere}/x` }).end())
    await expect(fetchWithoutRedirects(`${hub}/trpc/a`, { method: 'POST', headers: { authorization: 'Bearer t' }, body: '{}' })).rejects.toThrow()
    expect(reached).toBe(0)
  })
})
