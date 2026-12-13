import { describe, expect, it } from 'vitest'

import {
  HUB_UPDATES_MANIFEST_PATH,
  describeUpdateState,
  hubUpdateManifestUrl,
  planHubUpdates,
  samePlanTarget,
  decideHubUpdatesAction,
} from '../hub-updates.js'

describe('hubUpdateManifestUrl', () => {
  it('appends the manifest path and drops trailing slashes', () => {
    expect(hubUpdateManifestUrl('https://hub.example.com/')).toBe(`https://hub.example.com${HUB_UPDATES_MANIFEST_PATH}`)
    expect(hubUpdateManifestUrl('http://192.0.2.9:4443')).toBe(`http://192.0.2.9:4443${HUB_UPDATES_MANIFEST_PATH}`)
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

  it('A usable hub always yields a hub plan and carries no credential', () => {
    expect(planHubUpdates({ serverUrl: hub })).toEqual({
      kind: 'hub',
      override: { updateUrl: `${hub}${HUB_UPDATES_MANIFEST_PATH}`, requestHeaders: {} },
    })
  })

  it('carries the track as the channel header', () => {
    expect(planHubUpdates({ serverUrl: hub, track: 'beta' })).toEqual({
      kind: 'hub',
      override: { updateUrl: `${hub}${HUB_UPDATES_MANIFEST_PATH}`, requestHeaders: { 'expo-channel-name': 'beta' } },
    })
  })

  it('Without a usable hub falls back to EAS instead of a half override', () => {
    expect(planHubUpdates({ serverUrl: null })).toEqual({ kind: 'eas', reason: 'no-hub' })
    expect(planHubUpdates({ serverUrl: 'ftp://x' })).toEqual({
      kind: 'eas',
      reason: 'bad-url',
    })
  })
})

describe('samePlanTarget', () => {
  const a = planHubUpdates({ serverUrl: 'https://a.example.com' })
  it('the same hub is the same target', () => {
    expect(samePlanTarget(a, planHubUpdates({ serverUrl: 'https://a.example.com' }))).toBe(true)
  })
  it('sees a track change on the same hub', () => {
    const beta = planHubUpdates({ serverUrl: 'https://a.example.com', track: 'beta' })
    const stable = planHubUpdates({ serverUrl: 'https://a.example.com', track: 'stable' })
    expect(samePlanTarget(beta, stable)).toBe(false)
    expect(samePlanTarget(beta, planHubUpdates({ serverUrl: 'https://a.example.com', track: 'beta' }))).toBe(true)
  })
  it('sees another hub and no previous plan', () => {
    expect(samePlanTarget(a, planHubUpdates({ serverUrl: 'https://b.example.com' }))).toBe(false)
    expect(samePlanTarget(null, a)).toBe(false)
  })
})

describe('describeUpdateState', () => {
  it('names the source and what runs now', () => {
    const plan = planHubUpdates({ serverUrl: 'https://hub.example.com' })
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

  it('reports EAS without a hub and "disabled" when updates are off', () => {
    const plan = planHubUpdates({ serverUrl: null })
    expect(describeUpdateState({ updatesEnabled: true, isEmbeddedLaunch: true, updateId: null, runtimeVersion: null, plan }).source).toBe('eas')
    expect(describeUpdateState({ updatesEnabled: false, isEmbeddedLaunch: true, updateId: null, runtimeVersion: null, plan }).source).toBe('disabled')
  })
})

describe('decideHubUpdatesAction', () => {
  const hub = planHubUpdates({ serverUrl: 'https://hub.example.com' })
  const none = planHubUpdates({ serverUrl: null })

  it('a hub applies once per target, again on another hub', () => {
    expect(decideHubUpdatesAction(hub, null)).toBe('apply')
    expect(decideHubUpdatesAction(hub, hub)).toBe('none')
    expect(decideHubUpdatesAction(hub, planHubUpdates({ serverUrl: 'https://other.example.com' }))).toBe('apply')
  })

  it('no usable hub clears a leftover override once', () => {
    expect(decideHubUpdatesAction(none, null)).toBe('clear')
    expect(decideHubUpdatesAction(none, hub)).toBe('clear')
    expect(decideHubUpdatesAction(none, none)).toBe('none')
  })
})
