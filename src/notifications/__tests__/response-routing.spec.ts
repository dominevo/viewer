import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const DEFAULT_ID = 'expo.modules.notifications.actions.DEFAULT'
let listener: ((response: unknown) => void) | null = null
let last: unknown = null
let nativePresent = true
let os = 'ios'
let intent: { url?: string; requestIdentifier?: string } | null = null
const remove = vi.fn()
const consumePendingIntent = vi.fn(async () => intent)

vi.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: DEFAULT_ID,
  addNotificationResponseReceivedListener: (fn: (response: unknown) => void) => {
    listener = fn
    return { remove }
  },
  getLastNotificationResponse: () => last,
}))
vi.mock('dominevo-push-kit', () => ({ consumePendingIntent }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => (nativePresent ? {} : null) }))
vi.mock('react-native', () => ({ Platform: { get OS() { return os } } }))

const routing = await import('../response-routing.js')
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

const deps = () => ({ applyIncomingLink: vi.fn(), navigate: vi.fn(), openExternal: vi.fn() })

function response(actionIdentifier: string, data: Record<string, unknown> = {}, id = 'req-1') {
  return { actionIdentifier, notification: { date: 1, request: { identifier: id, content: { data } } } }
}

beforeEach(() => {
  listener = null
  last = null
  nativePresent = true
  os = 'ios'
  intent = null
  remove.mockReset()
  consumePendingIntent.mockClear()
})

describe('classifyNotificationUrl', () => {
  it('own universal link and own scheme are in-app, as a router path', () => {
    expect(routing.classifyNotificationUrl('https://viewer.dominevo.app/camera/7?at=1')).toEqual({
      kind: 'in-app',
      path: '/camera/7?at=1',
    })
    expect(routing.classifyNotificationUrl('https://viewer.dominevo.app/notifications')).toEqual({
      kind: 'in-app',
      path: '/notifications',
    })
    expect(routing.classifyNotificationUrl('dominevo://camera/7')).toEqual({ kind: 'in-app', path: '/camera/7' })
    expect(routing.classifyNotificationUrl('dominevo.dev://camera/7')).toEqual({ kind: 'in-app', path: '/camera/7' })
  })

  it('a foreign host, even one that looks alike, is external', () => {
    for (const url of [
      'https://example.com/camera/7',
      'https://viewer.dominevo.app.evil.test/camera/7',
      'https://evil.test/viewer.dominevo.app',
      'http://viewer.dominevo.app/camera/7',
    ]) {
      expect(routing.classifyNotificationUrl(url).kind, url).toBe('external')
    }
  })

  it('a protocol-relative or non-path link of our own is ignored, not routed', () => {
    for (const url of ['https://viewer.dominevo.app//evil.test/camera/1', 'dominevo://', 'https://viewer.dominevo.app']) {
      expect(routing.classifyNotificationUrl(url).kind, url).toBe('ignore')
    }
  })

  it('only read-only families are reachable: pairing, add-server, enrolment, auth, settings are ignored', () => {
    for (const url of [
      'dominevo://connect?hub=https://evil.test',
      'dominevo://add-server',
      'dominevo://enroll',
      'dominevo://auth/login',
      'dominevo://account',
      'dominevo://settings/notifications',
      'https://viewer.dominevo.app/connect?hub=https://evil.test',
      'https://viewer.dominevo.app/cameras',
    ]) {
      expect(routing.classifyNotificationUrl(url).kind, url).toBe('ignore')
    }
    for (const url of ['dominevo://events', 'dominevo://media/5', 'dominevo://grid/2', 'dominevo://camera/7']) {
      expect(routing.classifyNotificationUrl(url).kind, url).toBe('in-app')
    }
  })

  it('the hub default link shape: a saved hub stays on the link, an unknown one is dropped', () => {
    const known = (origin: string): boolean => origin === 'https://hub.example'
    const hubLink = 'https://viewer.dominevo.app/camera/7?at=1&hub=https://hub.example'
    expect(routing.classifyNotificationUrl(hubLink, known)).toEqual({
      kind: 'in-app',
      path: '/camera/7?at=1&hub=https://hub.example',
    })
    expect(routing.classifyNotificationUrl(hubLink.replace('hub.example', 'evil.test'), known)).toEqual({
      kind: 'in-app',
      path: '/camera/7?at=1',
    })
    expect(routing.classifyNotificationUrl(hubLink)).toEqual({ kind: 'in-app', path: '/camera/7?at=1' })
    // encoded key and encoded value of an unknown hub: still dropped
    expect(routing.classifyNotificationUrl('dominevo://events?%68ub=https%3A%2F%2Fevil.test&x=1', known)).toEqual({
      kind: 'in-app',
      path: '/events?x=1',
    })
    expect(routing.classifyNotificationUrl('dominevo://events?HUB=https://evil.test', known)).toEqual({
      kind: 'in-app',
      path: '/events',
    })
  })

  it('traversal and smuggled separators in the path are ignored', () => {
    for (const url of [
      'dominevo://camera/../connect',
      'https://viewer.dominevo.app/camera/%2e%2e/connect',
      'https://viewer.dominevo.app/camera/%2E%2E/connect',
      'https://viewer.dominevo.app/camera%2fx',
      'https://viewer.dominevo.app/camera%2Fx',
      'https://viewer.dominevo.app/camera/%5cadd-server',
      'https://viewer.dominevo.app/camera/\\add-server',
    ]) {
      expect(routing.classifyNotificationUrl(url).kind, url).toBe('ignore')
    }
  })

  it('a shell landing link (the sealed `open` of a push) is in-app, with its target and a saved hub kept', () => {
    const known = (origin: string): boolean => origin === 'https://hub.example.com'
    expect(routing.classifyNotificationUrl('dominevo://landing/viewer?t=camera%3A101@1766400000000')).toEqual({
      kind: 'in-app',
      path: '/landing/viewer?t=camera%3A101@1766400000000',
    })
    expect(
      routing.classifyNotificationUrl('dominevo://landing/notifications?t=delivery%3Aabc&hub=https%3A%2F%2Fhub.example.com', known),
    ).toEqual({ kind: 'in-app', path: '/landing/notifications?t=delivery%3Aabc&hub=https%3A%2F%2Fhub.example.com' })
    expect(
      routing.classifyNotificationUrl('dominevo://landing/viewer?t=camera%3A101&hub=https%3A%2F%2Fevil.test', known),
    ).toEqual({ kind: 'in-app', path: '/landing/viewer?t=camera%3A101' })
  })

  it('a landing link cannot climb out of its family or smuggle a separator', () => {
    for (const url of [
      'dominevo://landing/../settings',
      'dominevo://landing/%2e%2e/settings',
      'dominevo://landing%2fx/viewer',
      'https://viewer.dominevo.app/landing/..%5csettings',
      'https://viewer.dominevo.app/landingx/viewer',
    ]) {
      expect(routing.classifyNotificationUrl(url).kind, url).toBe('ignore')
    }
  })

  it('anything that is not a web or own-scheme link is ignored', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'tel://5551234', 'not a url', '']) {
      expect(routing.classifyNotificationUrl(url).kind, url).toBe('ignore')
    }
  })
})

describe('installNotificationResponseRouting', () => {
  it('routes an own-domain tap through applyIncomingLink and the router', async () => {
    const d = deps()
    routing.installNotificationResponseRouting(d)
    await flush()
    listener?.(response(DEFAULT_ID, { pushKitTapURL: 'https://viewer.dominevo.app/camera/7' }))
    await flush()
    expect(d.applyIncomingLink).toHaveBeenCalledWith('/camera/7')
    expect(d.navigate).toHaveBeenCalledWith('/camera/7')
    expect(d.openExternal).not.toHaveBeenCalled()
  })

  it('opens a foreign URL externally and never routes it in-app', async () => {
    const d = deps()
    routing.installNotificationResponseRouting(d)
    await flush()
    listener?.(response(DEFAULT_ID, { pushKitTapURL: 'https://example.com/x' }))
    await flush()
    expect(d.openExternal).toHaveBeenCalledWith('https://example.com/x')
    expect(d.applyIncomingLink).not.toHaveBeenCalled()
    expect(d.navigate).not.toHaveBeenCalled()
  })

  it('prefers the pending intent a button stored and consumes it', async () => {
    intent = { url: 'dominevo://camera/9', requestIdentifier: 'req-1' }
    const d = deps()
    routing.installNotificationResponseRouting(d)
    await flush()
    listener?.(response('pk.0', { pushKitTapURL: 'https://example.com/x' }))
    await flush()
    expect(consumePendingIntent).toHaveBeenCalled()
    expect(d.navigate).toHaveBeenCalledWith('/camera/9')
    expect(d.openExternal).not.toHaveBeenCalled()
  })

  it('a button without an intent does not fall back to the tap URL', async () => {
    const d = deps()
    routing.installNotificationResponseRouting(d)
    await flush()
    listener?.(response('pk.0', { pushKitTapURL: 'https://viewer.dominevo.app/camera/7' }))
    await flush()
    expect(d.navigate).not.toHaveBeenCalled()
    expect(d.openExternal).not.toHaveBeenCalled()
  })

  it('cold start: the launching response and the stored intent are routed once', async () => {
    last = response(DEFAULT_ID, { pushKitTapURL: 'https://viewer.dominevo.app/camera/7' })
    const d = deps()
    routing.installNotificationResponseRouting(d)
    await flush()
    listener?.(last)
    await flush()
    expect(d.navigate).toHaveBeenCalledTimes(1)
  })

  it('an intent written for another notification is discarded, never applied', async () => {
    intent = { url: 'dominevo://camera/9', requestIdentifier: 'req-OLD' }
    const d = deps()
    routing.installNotificationResponseRouting(d)
    await flush()
    listener?.(response('pk.0', {}, 'req-NEW'))
    await flush()
    expect(consumePendingIntent).toHaveBeenCalled()
    expect(d.navigate).not.toHaveBeenCalled()
    expect(d.applyIncomingLink).not.toHaveBeenCalled()
  })

  it('an intent with no response to match, or no identifier, is consumed and dropped', async () => {
    intent = { url: 'https://viewer.dominevo.app/camera/3', requestIdentifier: 'req-1' }
    const d = deps()
    routing.installNotificationResponseRouting(d)
    await flush()
    expect(consumePendingIntent).toHaveBeenCalled()
    expect(d.navigate).not.toHaveBeenCalled()
    intent = { url: 'dominevo://camera/4' }
    listener?.(response('pk.0', {}, 'req-2'))
    await flush()
    expect(d.navigate).not.toHaveBeenCalled()
  })

  it('a binary without the native module does nothing and does not throw', async () => {
    nativePresent = false
    const d = deps()
    expect(() => routing.installNotificationResponseRouting(d)).not.toThrow()
    await flush()
    expect(listener).toBeNull()
    expect(consumePendingIntent).not.toHaveBeenCalled()
    expect(d.navigate).not.toHaveBeenCalled()
  })

  it('does nothing off iOS', async () => {
    os = 'android'
    routing.installNotificationResponseRouting(deps())
    await flush()
    expect(listener).toBeNull()
  })

  it('the returned function removes the listener', async () => {
    const dispose = routing.installNotificationResponseRouting(deps())
    await flush()
    dispose()
    expect(remove).toHaveBeenCalledTimes(1)
  })
})

describe('the native side of the open link', () => {
  it('holds the same own schemes, so a URL it lets win over tap is one this router acts on', () => {
    const swift = readFileSync(
      fileURLToPath(new URL('../../../modules/push-kit/ios/Core/OpenAppButton.swift', import.meta.url)),
      'utf8',
    )
    const list = /static let ownSchemes: Set<String> = \[([^\]]*)\]/.exec(swift)?.[1] ?? ''
    const native = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1])
    expect([...native].sort()).toEqual([...routing.OWN_SCHEMES].sort())
  })
})
