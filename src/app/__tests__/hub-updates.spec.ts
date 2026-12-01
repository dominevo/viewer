import { describe, expect, it } from 'vitest'

import {
  HUB_UPDATES_MANIFEST_PATH,
  describeUpdateState,
  hubUpdateManifestUrl,
  planHubUpdates,
  samePlanTarget,
} from '../hub-updates.js'

describe('hubUpdateManifestUrl', () => {
  it('appends the manifest path and drops trailing slashes', () => {
    expect(hubUpdateManifestUrl('https://hub.example.com/')).toBe(`https://hub.example.com${HUB_UPDATES_MANIFEST_PATH}`)
    expect(hubUpdateManifestUrl('http://192.168.1.9:4443')).toBe(`http://192.168.1.9:4443${HUB_UPDATES_MANIFEST_PATH}`)
  })

  it('keeps a reverse-proxy path prefix', () => {
    expect(hubUpdateManifestUrl('https://example.com/dominevo/')).toBe(
      `https://example.com/dominevo${HUB_UPDATES_MANIFEST_PATH}`,
    )
  })

  it('refuses an address that cannot serve a manifest', () => {
    expect(hubUpdateManifestUrl(null)).toBeNull()
    expect(hubUpdateManifestUrl('  ')).toBeNull()
    expect(hubUpdateManifestUrl('not a url')).toBeNull()
    expect(hubUpdateManifestUrl('ftp://hub.example.com')).toBeNull()
    expect(hubUpdateManifestUrl('https://hub.example.com/?x=1')).toBeNull()
  })
})

describe('planHubUpdates', () => {
  const hub = 'https://hub.example.com'

  it('is OFF by default: EAS answers, nothing is overridden', () => {
    expect(planHubUpdates({ enabled: false, serverUrl: hub, token: 't' })).toEqual({ kind: 'eas', reason: 'off' })
  })

  it('ON points at the active hub with its Bearer token', () => {
    expect(planHubUpdates({ enabled: true, serverUrl: hub, token: 'abc' })).toEqual({
      kind: 'hub',
      override: {
        updateUrl: `${hub}${HUB_UPDATES_MANIFEST_PATH}`,
        requestHeaders: { Authorization: 'Bearer abc' },
      },
    })
  })

  it('ON while signed out still points at the hub, with no auth header', () => {
    const plan = planHubUpdates({ enabled: true, serverUrl: hub, token: null })
    expect(plan.kind).toBe('hub')
    if (plan.kind === 'hub') expect(plan.override.requestHeaders).toEqual({})
  })

  it('ON without a usable hub falls back to EAS instead of a half override', () => {
    expect(planHubUpdates({ enabled: true, serverUrl: null, token: null })).toEqual({ kind: 'eas', reason: 'no-hub' })
    expect(planHubUpdates({ enabled: true, serverUrl: 'ftp://x', token: null })).toEqual({
      kind: 'eas',
      reason: 'bad-url',
    })
  })
})

describe('samePlanTarget', () => {
  const a = planHubUpdates({ enabled: true, serverUrl: 'https://a.example.com', token: 'one' })
  it('ignores a renewed token', () => {
    expect(samePlanTarget(a, planHubUpdates({ enabled: true, serverUrl: 'https://a.example.com', token: 'two' }))).toBe(true)
  })
  it('sees another hub, and the switch off', () => {
    expect(samePlanTarget(a, planHubUpdates({ enabled: true, serverUrl: 'https://b.example.com', token: 'one' }))).toBe(false)
    expect(samePlanTarget(a, planHubUpdates({ enabled: false, serverUrl: 'https://a.example.com', token: 'one' }))).toBe(false)
    expect(samePlanTarget(null, a)).toBe(false)
  })
})

describe('describeUpdateState', () => {
  it('names the source and what runs now', () => {
    const plan = planHubUpdates({ enabled: true, serverUrl: 'https://hub.example.com', token: null })
    expect(
      describeUpdateState({ updatesEnabled: true, isEmbeddedLaunch: false, updateId: 'u1', runtimeVersion: '0.1.11', plan }),
    ).toEqual({
      source: 'hub',
      hubManifestUrl: `https://hub.example.com${HUB_UPDATES_MANIFEST_PATH}`,
      embedded: false,
      updateId: 'u1',
      runtime: '0.1.11',
    })
  })

  it('reports EAS when the setting is off and "disabled" when updates are off', () => {
    const plan = planHubUpdates({ enabled: false, serverUrl: null, token: null })
    expect(describeUpdateState({ updatesEnabled: true, isEmbeddedLaunch: true, updateId: null, runtimeVersion: null, plan }).source).toBe('eas')
    expect(describeUpdateState({ updatesEnabled: false, isEmbeddedLaunch: true, updateId: null, runtimeVersion: null, plan }).source).toBe('disabled')
  })
})
