import { describe, expect, it } from 'vitest'

import { boundKitPlaces, MAX_KIT_PLACE_LENGTH, MAX_KIT_PLACES_PER_APP, storableKitPlace, MAX_PLACES, MAX_NAV_STATE_LENGTH, framePlaceOf, isCredentialName, isSamePage, parseNavState, parsePlaces, pathnameOf, safeSearch, serializePlaces, storableNavState } from '../place-model.js'

const none = new Set<string>()

describe('which page of a framed app is remembered', () => {
  it('a page, with its tab', () => {
    expect(framePlaceOf('/devices/7?tab=events', '/')).toEqual({ kind: 'page', path: '/devices/7?tab=events' })
  })

  it.each(['/', '/?token=abc'])('the start of the app is nothing to come back to: %s', (path) => {
    expect(framePlaceOf(path, '/')).toEqual({ kind: 'root' })
  })

  it.each([
    '/login', '/login?next=/x', '/logout', '/change-password', '/approve?code=1', '/api/auth/browser-handoff?code=x', '/LOGIN',
    'https://evil.example/x', '//evil.example', '/a/../b', '/a\\b', '', `/${'a'.repeat(3000)}`,
  ])('never a sign-in page or a path that is not the hub\'s: %s', (path) => {
    expect(framePlaceOf(path, '/')).toEqual({ kind: 'refused' })
  })

  it('a refusal by the hub is told apart', () => {
    expect(framePlaceOf('/access-denied?from=/x', '/')).toEqual({ kind: 'denied' })
  })

  it('an addon page stays inside its own mount', () => {
    expect(framePlaceOf('/app/x', '/app/x')).toEqual({ kind: 'root' })
    expect(framePlaceOf('/app/x/rooms?tab=2', '/app/x')).toEqual({ kind: 'page', path: '/app/x/rooms?tab=2' })
    expect(framePlaceOf('/app/xy/rooms', '/app/x')).toEqual({ kind: 'refused' })
    expect(framePlaceOf('/system/nodes', '/app/x')).toEqual({ kind: 'refused' })
    expect(framePlaceOf('/addon/x/builder/files', '/addon/x/builder/')).toEqual({ kind: 'page', path: '/addon/x/builder/files' })
  })
})

describe('the query of a remembered page', () => {
  it.each(['code', 'token', 'access_token', 'accessToken', 'apiKey', 'api_key', 'key', 'secret', 'clientSecret', 'state', 'password', 'otp', 'sessionId'])('%s reads as a credential', (name) => {
    expect(isCredentialName(name)).toBe(true)
  })
  it.each(['tab', 'node', 'deviceId', 'keyboard', 'estate', 'q', 'sub', 'integration'])('%s does not', (name) => {
    expect(isCredentialName(name)).toBe(false)
  })

  it('keeps the rest untouched, and drops a value that is a credential by its look', () => {
    expect(safeSearch('?tab=a%20b&code=1&%74oken=2&node=hub')).toBe('?tab=a%20b&node=hub')
    expect(safeSearch('?a=eyJhbGciOi.x.y&b=secret%3A%2F%2Fz&c=' + 'f'.repeat(64) + '&d=%2Fx%3Ftoken%3D1')).toBe('')
    expect(safeSearch('?tab=%E0%A4%A')).toBe('?tab=%E0%A4%A')
  })

  it('a log line carries the pathname only', () => {
    expect(pathnameOf('/x/y?token=1#z')).toBe('/x/y')
  })

  it('two addresses of one page are the same page', () => {
    expect(isSamePage('/x?tab=1', '/x/')).toBe(true)
    expect(isSamePage('/x', '/xy')).toBe(false)
  })
})

describe('what of a navigation state is written', () => {
  const player = { index: 1, routes: [{ name: 'Movie', key: 'm', params: { id: 7 } }, { name: 'Play', key: 'p' }] }

  it('a route known to play is cut, the one under it is the focus', () => {
    expect(storableNavState(player, new Set(['Play']))).toEqual({ index: 0, routes: [{ name: 'Movie', key: 'm', params: { id: 7 } }] })
  })

  it('only plain JSON params: a route that needs anything else is cut, an absent one is left out', () => {
    const routes = [{ name: 'A', params: { at: undefined, list: [1, 'x', null, { deep: true }] } }, { name: 'B', params: { onPick: () => undefined } }, { name: 'C', params: { when: new Date(0) } }, { name: 'D', params: { n: Number.NaN } }, { name: 'E', params: { accessToken: 'x' } }]
    expect(storableNavState({ index: 4, routes }, none)).toEqual({ index: 0, routes: [{ name: 'A', params: { list: [1, 'x', null, { deep: true }] } }] })
  })

  it('a cycle and a state over the bound are not written', () => {
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(storableNavState({ routes: [{ name: 'A', params: loop }] }, none)).toBeUndefined()
    expect(storableNavState({ routes: [{ name: 'A', params: { text: 'x'.repeat(MAX_NAV_STATE_LENGTH) } }] }, none)).toBeUndefined()
  })
})

describe('what is read back', () => {
  it.each([null, 3, [], {}, { routes: [] }, { routes: [{}] }, { routes: [{ name: 'A' }], index: 4 }, { routes: [{ name: 'A', params: 'x' }] }, { routes: [{ name: 'A', state: { routes: 1 } }] }])('a damaged state is dropped: %j', (raw) => {
    expect(parseNavState(raw)).toBeUndefined()
  })

  it.each(['', '{', 'null', '[]', '{"userId":"a","frames":3,"navs":[1]}', '{"userId":"a","frames":{"x":{"path":"//evil"}},"navs":{"y":{"state":{}}}}'])('a damaged document is an empty one: %s', (raw) => {
    expect(parsePlaces(raw, 'a')).toEqual({ frames: {}, navs: {}, sections: {}, places: {} })
  })

  it('a document is read by the person who wrote it only', () => {
    const doc = { frames: { admin: { path: '/devices', tries: 0, at: 1 } }, navs: {}, sections: {}, places: {} }
    expect(parsePlaces(serializePlaces(doc, 'a'), 'a')).toEqual(doc)
    expect(parsePlaces(serializePlaces(doc, 'a'), 'b')).toEqual({ frames: {}, navs: {}, sections: {}, places: {} })
  })

  it('is bounded: the apps used longest ago go', () => {
    const frames = Object.fromEntries(Array.from({ length: MAX_PLACES + 5 }, (_, at) => [`app${String(at)}`, { path: '/x', tries: 0, at }]))
    const read = parsePlaces(serializePlaces({ frames, navs: {}, sections: {}, places: {} }, 'a'), 'a')
    expect(Object.keys(read.frames)).toHaveLength(MAX_PLACES)
    expect(read.frames.app0).toBeUndefined()
  })
})

describe('what a screen or a page was given that is not written', () => {
  const kept = (params: object) => storableNavState({ routes: [{ name: 'Browse' }, { name: 'Item', params }] }, new Set())?.routes.map((route) => route.name)

  it.each([{ pin: '1234' }, { authCode: 'x' }, { nested: { sessionId: 'x' } }, { url: 'https://host/file?access_token=abc' }, { url: 'https://user:word@host/file' }, { link: '/file#token=abc' }, { v: `eyJhbGciOi.${'a'.repeat(20)}` }])('a screen with a credential is left out: %j', (params) => {
    expect(kept(params)).toEqual(['Browse'])
  })

  it.each([{ id: 7, q: 'what is this? a test' }, { url: 'https://host/file?size=large' }, { keyboard: true }])('an ordinary one stays: %j', (params) => {
    expect(kept(params)).toEqual(['Browse', 'Item'])
  })

  it('a one-time instruction of a page is not repeated', () => {
    expect(safeSearch('?tab=nodes&unlockNode=n1&returnTo=http%3A%2F%2Fhost')).toBe('?tab=nodes')
  })
})

describe('a place an app names itself', () => {
  it.each(['kitchen', 7, true, { kind: 'rule', id: 'r1', page: null }, { list: ['a', 'b'] }])('is kept: %j', (value) => {
    expect(storableKitPlace('open', value)).toEqual({ value })
  })

  it.each([undefined, null, Number.NaN, () => undefined, new Date(0), { token: 'x' }, 'https://host/?access_token=abc', 'x'.repeat(MAX_KIT_PLACE_LENGTH)])('is not kept: %s', (value) => {
    expect(storableKitPlace('open', value)).toBeNull()
  })

  it.each(['', 'x'.repeat(65), 'accessToken'])('nor under the name "%s"', (name) => {
    expect(storableKitPlace(name, 'kitchen')).toBeNull()
  })

  it('a value that throws when it is read is not kept', () => {
    const hostile = Object.defineProperty({}, 'room', { enumerable: true, get: () => { throw new Error('no') } })
    expect(storableKitPlace('open', hostile)).toBeNull()
  })

  it('is judged again when it is read back', () => {
    const places = { 'a|b|room': { value: 'kitchen', tries: 1, at: 2 }, 'a|b|bad': { value: { token: 'x' } }, 'a|b|none': {}, 'a|b|': { value: 'x' }, stray: { value: 'x' }, 'a|b|odd|name': { value: 'x', at: 1 } }
    expect(parsePlaces(JSON.stringify({ userId: 'u', places }), 'u').places).toEqual({ 'a|b|room': { value: 'kitchen', tries: 1, at: 2 }, 'a|b|odd|name': { value: 'x', tries: 0, at: 1 } })
  })

  it('an app that uses many names loses its own oldest, never the place of another app', () => {
    const many = Object.fromEntries(Array.from({ length: MAX_KIT_PLACES_PER_APP + 3 }, (_, at) => [`a|greedy|n${String(at)}`, { value: at, tries: 0, at: at + 10 }]))
    const kept = boundKitPlaces({ 'a|quiet|room': { value: 'kitchen', tries: 0, at: 1 }, ...many })
    expect(Object.keys(kept)).toHaveLength(MAX_KIT_PLACES_PER_APP + 1)
    expect(kept['a|quiet|room']).toBeDefined()
    expect(kept['a|greedy|n2']).toBeUndefined()
    expect(kept['a|greedy|n3']).toBeDefined()
  })
})
