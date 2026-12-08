import { describe, expect, it } from 'vitest'
import {
  appEntitlements,
  extensionEntitlements,
  extensionInfoPlist,
  infoPlistKeys,
  resolveOptions,
} from '../options'

const ios = { bundleIdentifier: 'app.example.viewer', appleTeamId: 'TEAM123456' }

describe('push kit plugin options', () => {
  it('derives the groups from the bundle id of the variant', () => {
    const options = resolveOptions({ ios })
    expect(options.appGroup).toBe('group.app.example.viewer')
    expect(options.keychainGroup).toBe('app.example.viewer.pushkit')
    expect(options.teamId).toBe('TEAM123456')
  })

  it('writes every key the Swift config reads, and no other id', () => {
    const keys = infoPlistKeys(resolveOptions({ ios }))
    expect(Object.keys(keys).sort()).toEqual([
      'PushKitAppGroup',
      'PushKitCategoryId',
      'PushKitDarwinNotificationName',
      'PushKitDatabasePath',
      'PushKitKeychainGroup',
      'PushKitServicePrefix',
      'PushKitTeamId',
    ])
    expect(Object.values(keys).every((value) => value.length > 0)).toBe(true)
  })

  it('refuses what the Swift side would refuse', () => {
    expect(() => resolveOptions({ ios }, { keychainGroup: 'app.example.*' })).toThrow(/wildcard/)
    expect(() => resolveOptions({ ios }, { appGroup: 'app.example' })).toThrow(/group\./)
    expect(() => resolveOptions({ ios }, { databasePath: '../x.db' })).toThrow(/relative/)
    expect(() => resolveOptions({ ios: { bundleIdentifier: 'a.b' } })).toThrow(/teamId/)
    expect(() => resolveOptions({})).toThrow(/bundleIdentifier/)
  })

  it('keeps the app default keychain group FIRST so stored secrets stay readable', () => {
    const next = appEntitlements({ 'aps-environment': 'development' }, resolveOptions({ ios }))
    expect(next['keychain-access-groups']).toEqual([
      '$(AppIdentifierPrefix)app.example.viewer',
      '$(AppIdentifierPrefix)app.example.viewer.pushkit',
    ])
    expect(next['com.apple.security.application-groups']).toEqual(['group.app.example.viewer'])
    expect(next['com.apple.developer.usernotifications.communication']).toBe(true)
    expect(next['aps-environment']).toBe('development')
  })

  it('is idempotent on entitlements already written', () => {
    const options = resolveOptions({ ios })
    const once = appEntitlements({}, options)
    expect(appEntitlements(once, options)).toEqual(once)
  })

  it('can leave the communication style out', () => {
    const options = resolveOptions({ ios }, { communication: false })
    expect(appEntitlements({}, options)).not.toHaveProperty('com.apple.developer.usernotifications.communication')
    expect(extensionInfoPlist(options)).not.toHaveProperty('NSUserActivityTypes')
  })

  it('gives the extension its own group only, with the intent type declared', () => {
    const options = resolveOptions({ ios })
    expect(extensionEntitlements(options)['keychain-access-groups']).toEqual([
      '$(AppIdentifierPrefix)app.example.viewer.pushkit',
    ])
    const plist = extensionInfoPlist(options)
    expect(plist.NSUserActivityTypes).toEqual(['INSendMessageIntent'])
    expect(plist.NSAppTransportSecurity).toEqual({ NSAllowsLocalNetworking: true })
    expect(plist.PushKitTeamId).toBe('TEAM123456')
  })
})
