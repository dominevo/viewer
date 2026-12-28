import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  appEntitlements,
  contentExtensionInfoPlist,
  contentExtensionStoryboard,
  extensionEntitlements,
  extensionSpecs,
  extensionInfoPlist,
  backgroundModes,
  infoPlistKeys,
  resolveOptions,
  liveActivityInfoPlistKeys,
  ringInfoPlistKeys,
  watchEntitlements,
  watchInfoPlist,
  watchSpec,
  watchLocalizedInfoPlist,
  infoPlistStringsFile,
  widgetEntitlements,
  widgetSpecs,
} from '../options'
import { createRequire } from 'node:module'

const { withEasExtension } = createRequire(import.meta.url)('../index')

const ios = { bundleIdentifier: 'app.example.viewer', appleTeamId: 'TEAM123456' }

/** Plain HTTP on the LAN and on a private mesh, nowhere else. */
const LAN_AND_MESH = {
  NSAllowsLocalNetworking: true,
  NSExceptionDomains: { '100.64.0.0/10': { NSExceptionAllowsInsecureHTTPLoads: true } },
}

describe('Live Activity (planning#1596)', () => {
  it('is declared by the app exactly when the widget extension that draws it is built', () => {
    expect(liveActivityInfoPlistKeys(resolveOptions({ ios }, { widgets: true }))).toEqual({ NSSupportsLiveActivities: true })
    expect(liveActivityInfoPlistKeys(resolveOptions({ ios }))).toEqual({})
  })
})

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
      'PushKitMediaCategoryId',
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

  it('adds the App Attest environment, production unless a variant says otherwise', () => {
    const production = appEntitlements({}, resolveOptions({ ios }))
    expect(production['com.apple.developer.devicecheck.appattest-environment']).toBe('production')
    const development = appEntitlements({}, resolveOptions({ ios }, { appAttestEnvironment: 'development' }))
    expect(development['com.apple.developer.devicecheck.appattest-environment']).toBe('development')
  })

  it('can leave App Attest out, and refuses an unknown environment', () => {
    const none = appEntitlements({}, resolveOptions({ ios }, { appAttestEnvironment: 'none' }))
    expect(none).not.toHaveProperty('com.apple.developer.devicecheck.appattest-environment')
    // @ts-expect-error an environment the type forbids: the plugin still refuses it at build time
    expect(() => resolveOptions({ ios }, { appAttestEnvironment: 'staging' })).toThrow(/appAttestEnvironment/)
  })

  it('never gives an extension the App Attest entitlement', () => {
    expect(extensionEntitlements(resolveOptions({ ios }))).not.toHaveProperty(
      'com.apple.developer.devicecheck.appattest-environment',
    )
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

  it("gives the service extension the app's URL scheme, which the open landing link is built on", () => {
    expect(extensionInfoPlist(resolveOptions({ ios, scheme: 'dominevo.dev' })).WidgetTargetScheme).toBe('dominevo.dev')
    expect(extensionInfoPlist(resolveOptions({ ios, scheme: 'dominevo' }, { scheme: 'other' })).WidgetTargetScheme).toBe('other')
    expect(extensionInfoPlist(resolveOptions({ ios }))).not.toHaveProperty('WidgetTargetScheme')
  })

  it('gives the extension its own group only, with the intent type declared', () => {
    const options = resolveOptions({ ios })
    expect(extensionEntitlements(options)['keychain-access-groups']).toEqual([
      '$(AppIdentifierPrefix)app.example.viewer.pushkit',
    ])
    const plist = extensionInfoPlist(options)
    expect(plist.NSUserActivityTypes).toEqual(['INSendMessageIntent'])
    expect(plist.NSAppTransportSecurity).toEqual(LAN_AND_MESH)
    expect(plist.PushKitTeamId).toBe('TEAM123456')
  })

  describe('the content extension target', () => {
    const options = resolveOptions({ ios }, { categoryId: 'app-dynamic' })

    it('answers for the kit category only and hides the default content', () => {
      const plist = contentExtensionInfoPlist(options)
      const ext = plist.NSExtension as {
        NSExtensionPointIdentifier: string
        NSExtensionPrincipalClass?: string
        NSExtensionMainStoryboard?: string
        NSExtensionAttributes: Record<string, unknown>
      }
      expect(ext.NSExtensionPointIdentifier).toBe('com.apple.usernotifications.content-extension')
      expect(ext.NSExtensionMainStoryboard).toBe('MainInterface')
      expect(ext.NSExtensionPrincipalClass).toBeUndefined()
      expect(ext.NSExtensionAttributes.UNNotificationExtensionCategory).toEqual(['app-dynamic', 'app-dynamic-media'])
      expect(ext.NSExtensionAttributes.UNNotificationExtensionDefaultContentHidden).toBe(true)
      expect(ext.NSExtensionAttributes.UNNotificationExtensionUserInteractionEnabled).toBe(true)
      expect(ext.NSExtensionAttributes.UNNotificationExtensionMediaPlayback).toBeUndefined()
    })

    it('explains the microphone: the live view can talk back (planning#1298)', () => {
      expect(String(contentExtensionInfoPlist(options).NSMicrophoneUsageDescription)).not.toBe('')
    })

    it('leaves no build variable in the NSExtension dictionary for the system to resolve', () => {
      const text = JSON.stringify(contentExtensionInfoPlist(options).NSExtension)
      expect(text).not.toContain('$(')
    })

    it('ships the storyboard the extension launches from, naming the target module', () => {
      const spec = extensionSpecs(options).find((s) => s.name === options.contentExtensionName)
      expect(spec?.storyboard?.fileName).toBe('MainInterface.storyboard')
      expect(contentExtensionStoryboard(options)).toContain(
        `customClass="NotificationViewController" customModule="${options.contentExtensionName}"`,
      )
      expect(extensionSpecs(options).find((s) => s.name === options.extensionName)?.storyboard).toBeUndefined()
    })

    it('binds the media category too, and a custom one replaces the derived default', () => {
      const custom = resolveOptions({ ios }, { categoryId: 'a', mediaCategoryId: 'b-media' })
      const ext = contentExtensionInfoPlist(custom).NSExtension as {
        NSExtensionAttributes: Record<string, unknown>
      }
      expect(ext.NSExtensionAttributes.UNNotificationExtensionCategory).toEqual(['a', 'b-media'])
      expect(contentExtensionInfoPlist(custom).PushKitMediaCategoryId).toBe('b-media')
      expect(resolveOptions({ ios }).mediaCategoryId).toBe('push-kit-dynamic-media')
    })

    it('refuses a media category equal to the button category or not a plain identifier', () => {
      expect(() => resolveOptions({ ios }, { categoryId: 'x', mediaCategoryId: 'x' })).toThrow(/differ/)
      expect(() => resolveOptions({ ios }, { mediaCategoryId: 'bad id' })).toThrow(/mediaCategoryId/)
    })

    it('reads the same config keys and may call a LAN hub, like the service extension', () => {
      const plist = contentExtensionInfoPlist(options)
      expect(plist.PushKitAppGroup).toBe('group.app.example.viewer')
      expect(plist.PushKitKeychainGroup).toBe('app.example.viewer.pushkit')
      expect(plist.PushKitCategoryId).toBe('app-dynamic')
      expect(plist.NSAppTransportSecurity).toEqual(LAN_AND_MESH)
      expect(plist).not.toHaveProperty('NSUserActivityTypes')
    })

    it('is a second target with its own bundle id, sources and the same shared groups', () => {
      const [service, content] = extensionSpecs(options)
      expect(service.name).not.toBe(content.name)
      expect(service.bundleSuffix).not.toBe(content.bundleSuffix)
      expect(service.folders).toEqual(['Core', 'ServiceExtension'])
      expect(content.folders).toEqual(['Core', 'WidgetViews', 'ContentExtension'])
      expect(content.linkFrameworks).toEqual(['UserNotificationsUI', 'UserNotifications'])
      // One entitlements shape for both: the app group and the kit keychain group, no wildcard.
      expect(extensionEntitlements(options)).toEqual({
        'com.apple.security.application-groups': ['group.app.example.viewer'],
        'keychain-access-groups': ['$(AppIdentifierPrefix)app.example.viewer.pushkit'],
      })
    })

    it('refuses two extensions that would collide', () => {
      expect(() => resolveOptions({ ios }, { contentExtensionName: 'PushKitNotificationService' })).toThrow(/different names/)
      expect(() =>
        resolveOptions({ ios }, { contentExtensionBundleSuffix: 'PushKitNotificationService' }),
      ).toThrow(/suffixes/)
      expect(() => resolveOptions({ ios }, { contentExtensionName: 'bad name' })).toThrow(/plain identifier/)
    })
  })

  it('keeps the ring off unless a build asks for it', () => {
    const off = resolveOptions({ ios })
    expect(ringInfoPlistKeys(off)).toEqual({})
    expect(backgroundModes(['audio'], off)).toEqual(['audio'])
    // The extensions never get the switch: only the app registers for call pushes.
    expect(Object.keys(extensionInfoPlist(resolveOptions({ ios }, { ring: true })))).not.toContain('PushKitRingEnabled')
  })

  it('writes the switch and the call background mode when the ring is on', () => {
    const on = resolveOptions({ ios }, { ring: true })
    expect(ringInfoPlistKeys(on)).toEqual({ PushKitRingEnabled: true, PushKitRingCallerLabel: 'Doorbell' })
    expect(backgroundModes(['audio', 'voip'], on)).toEqual(['audio', 'voip'])
    expect(backgroundModes(undefined, on)).toEqual(['voip'])
  })

  describe('the walkie (planning#1305)', () => {
    it('adds nothing unless a build asks for it', () => {
      const off = resolveOptions({ ios })
      expect(appEntitlements({}, off)).not.toHaveProperty('com.apple.developer.push-to-talk')
      expect(backgroundModes(['audio'], off)).toEqual(['audio'])
      expect(watchInfoPlist(resolveOptions({ ios }, { watch: true })).UIBackgroundModes).toEqual(['audio'])
    })

    it('has no Push to Talk entitlement or background mode: the wake is a call push', () => {
      const on = resolveOptions({ ios }, { walkie: true, ring: true })
      expect(appEntitlements({}, on)).not.toHaveProperty('com.apple.developer.push-to-talk')
      expect(backgroundModes(['audio'], on)).toEqual(['audio', 'voip'])
      expect(backgroundModes(undefined, resolveOptions({ ios }, { walkie: true }))).toEqual(['voip', 'audio'])
      expect(backgroundModes(undefined, on)).not.toContain('push-to-talk')
    })

    it('switches the walkie on in the Info.plist without switching the doorbell on', () => {
      expect(ringInfoPlistKeys(resolveOptions({ ios }, { walkie: true }))).toEqual({ PushKitWalkieEnabled: true })
      expect(ringInfoPlistKeys(resolveOptions({ ios }))).toEqual({})
    })

    it('lets the watch be woken by a call push', () => {
      const options = resolveOptions({ ios }, { watch: true, walkie: true })
      expect(watchInfoPlist(options).UIBackgroundModes).toEqual(['audio', 'voip'])
    })
  })

  describe('the watch app target', () => {
    it('is absent unless enabled', () => {
      expect(watchSpec(resolveOptions({ ios }))).toBeNull()
      expect(watchSpec(resolveOptions({ ios }, { watch: true }))).not.toBeNull()
    })

    it('derives its bundle id suffix and companion id from the main bundle id', () => {
      const options = resolveOptions({ ios }, { watch: true })
      const spec = watchSpec(options)
      expect(spec?.bundleSuffix).toBe('watchkitapp')
      expect(`${options.bundleIdentifier}.${spec?.bundleSuffix}`).toBe('app.example.viewer.watchkitapp')
      const plist = watchInfoPlist(options)
      expect(plist.WKCompanionAppBundleIdentifier).toBe('app.example.viewer')
      expect(plist.WKApplication).toBe(true)
      // Push-to-talk needs the usage string on the watch target itself, not only on the content extension.
      expect(String(plist.NSMicrophoneUsageDescription)).toMatch(/talk/i)
      expect(plist.CFBundleDisplayName).toBe('Dominevo')
      expect(watchInfoPlist({ ...options, bundleIdentifier: 'app.example.viewer.dev' }).WKCompanionAppBundleIdentifier).toBe(
        'app.example.viewer.dev',
      )
    })

    it('takes its permission text from the locale catalogs, one InfoPlist.strings per language', () => {
      const catalogs = Object.fromEntries(
        ['en', 'it'].map((l) => [l, JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../../../locales/${l}.json`), 'utf8'))]),
      )
      const localized = watchLocalizedInfoPlist(catalogs)
      expect(Object.keys(localized)).toEqual(['en', 'it'])
      expect(localized.it.NSMicrophoneUsageDescription).not.toBe(localized.en.NSMicrophoneUsageDescription)
      expect(localized.it.NSMicrophoneUsageDescription).toMatch(/microfono/)
      // The plugin's own English fallback never drifts from the catalog the plugin overrides it with.
      expect(watchInfoPlist(resolveOptions({ ios }, { watch: true })).NSMicrophoneUsageDescription).toBe(
        localized.en.NSMicrophoneUsageDescription,
      )
      expect(() => watchLocalizedInfoPlist({ en: {} })).toThrow(/native.watch.micUsage/)
      expect(infoPlistStringsFile({ K: 'a "b" \\ c\nd' })).toBe('"K" = "a \\"b\\" \\\\ c\\nd";\n')
    })

    it('shares the extensions app group and keychain group, and compiles only its own folder', () => {
      const options = resolveOptions({ ios }, { watch: true })
      expect(watchEntitlements(options)).toEqual(extensionEntitlements(options))
      expect(watchSpec(options)?.folders).toEqual(['Core', 'WatchCore', 'WatchUI', 'WidgetViews', 'Walkie', 'Watch'])
      expect(watchSpec(options)?.resourceFolders).toEqual(['WatchProbeResources'])
    })

    it('refuses a target name or suffix that would collide with an extension', () => {
      expect(() => resolveOptions({ ios }, { watch: true, watchName: 'PushKitNotificationService' })).toThrow(/target name/)
      expect(() => resolveOptions({ ios }, { watch: true, watchBundleSuffix: 'PushKitNotificationContent' })).toThrow(/suffix/)
    })
  })

  describe('the EAS extension list', () => {
    type EasEntry = { targetName: string; bundleIdentifier: string; entitlements: unknown }
    const entriesOf = (config: { extra: { eas: { build: { experimental: { ios: { appExtensions: EasEntry[] } } } } } }) =>
      config.extra.eas.build.experimental.ios.appExtensions

    it('lists only the two extensions when the watch is off', () => {
      const options = resolveOptions({ ios })
      const entries = entriesOf(withEasExtension({}, options))
      expect(entries.map((e) => e.targetName)).toEqual([options.extensionName, options.contentExtensionName])
      expect(entries.map((e) => e.bundleIdentifier)).toEqual([
        'app.example.viewer.PushKitNotificationService',
        'app.example.viewer.PushKitNotificationContent',
      ])
      expect(JSON.stringify(entries)).not.toContain('watchkitapp')
    })

    it('adds the watch App ID with the shared entitlements when the watch is on, and keeps the rest unchanged', () => {
      const off = resolveOptions({ ios })
      const on = resolveOptions({ ios }, { watch: true })
      const base = { name: 'x', extra: { other: 1 } }
      const offOut = withEasExtension(base, off)
      const onOut = withEasExtension(base, on)
      expect(onOut.extra.other).toBe(1)
      const watchEntry = entriesOf(onOut).find((e) => e.targetName === on.watchName)
      expect(watchEntry).toEqual({
        targetName: 'DominevoWatch',
        bundleIdentifier: 'app.example.viewer.watchkitapp',
        entitlements: watchEntitlements(on),
      })
      expect(entriesOf(onOut).filter((e) => e.targetName !== on.watchName)).toEqual(entriesOf(offOut))
    })
  })
  describe('the widget extensions', () => {
    it('are absent unless enabled, and the EAS list is then byte-for-byte the watch-era one', () => {
      const off = resolveOptions({ ios }, { watch: true })
      expect(widgetSpecs(off)).toEqual([])
      expect(JSON.stringify(withEasExtension({}, off))).not.toContain('widgets')
    })

    it('derive their bundle ids, SDK and deployment targets, and name the parent app', () => {
      const options = resolveOptions({ ios }, { watch: true, widgets: true, watchWidgets: true })
      const [phone, watch] = widgetSpecs(options)
      expect(`${options.bundleIdentifier}.${phone.bundleSuffix}`).toBe('app.example.viewer.widgets')
      expect(phone).toMatchObject({ name: 'DominevoWidgets', platform: 'ios', deploymentTarget: '18.0', folders: ['Core', 'WatchCore', 'WidgetViews', 'Widgets'], parentSuffix: null })
      expect(`${options.bundleIdentifier}.${watch.bundleSuffix}`).toBe('app.example.viewer.watchkitapp.widgets')
      expect(watch).toMatchObject({ name: 'DominevoWatchWidgets', platform: 'watchos', deploymentTarget: '11.0', folders: ['Core', 'WatchCore', 'WatchUI', 'WidgetViews', 'WatchWidgets'], parentName: 'DominevoWatch' })
      expect(phone.infoPlist.NSExtension).toEqual({ NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' })
      expect(watch.infoPlist.NSExtension).toEqual({ NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' })
    })

    it('share the App Group and the kit keychain group (the design widget reads the push credential)', () => {
      const options = resolveOptions({ ios }, { watch: true, widgets: true, watchWidgets: true })
      const [phone, watch] = widgetSpecs(options)
      for (const spec of [phone, watch]) {
        expect(widgetEntitlements(options, spec)).toMatchObject({
          'com.apple.security.application-groups': ['group.app.example.viewer'],
          'keychain-access-groups': watchEntitlements(options)['keychain-access-groups'],
        })
      }
    })

    it('give the phone widgets, and only them, the push entitlement their widget push needs (planning#1443)', () => {
      const options = resolveOptions({ ios }, { watch: true, widgets: true, watchWidgets: true })
      const [phone, watch] = widgetSpecs(options)
      expect(widgetEntitlements(options, phone)['aps-environment']).toBe('development')
      expect(widgetEntitlements(options, watch)).not.toHaveProperty('aps-environment')
    })

    it('carry the keychain group key where they carry the keychain entitlement', () => {
      const options = resolveOptions({ ios }, { watch: true, widgets: true, watchWidgets: true })
      const [phone, watch] = widgetSpecs(options)
      for (const spec of [phone, watch]) {
        expect(spec.infoPlist.PushKitKeychainGroup).toBe('app.example.viewer.pushkit')
        expect(spec.infoPlist.PushKitAppGroup).toBe('group.app.example.viewer')
      }
    })

    it("carry the app's URL scheme for the design widget's tap, from the expo config or the prop", () => {
      const [fromConfig] = widgetSpecs(resolveOptions({ ios, scheme: 'dominevo.dev' }, { widgets: true }))
      expect(fromConfig.infoPlist.WidgetTargetScheme).toBe('dominevo.dev')
      const [fromProp] = widgetSpecs(resolveOptions({ ios, scheme: 'dominevo' }, { widgets: true, scheme: 'other' }))
      expect(fromProp.infoPlist.WidgetTargetScheme).toBe('other')
      const [none] = widgetSpecs(resolveOptions({ ios }, { widgets: true }))
      expect(none.infoPlist).not.toHaveProperty('WidgetTargetScheme')
    })

    it('refuse watchWidgets without the watch app', () => {
      expect(() => resolveOptions({ ios }, { watchWidgets: true })).toThrow(/watchWidgets needs `watch`/)
      expect(() => resolveOptions({ ios }, { watch: true, watchWidgets: true })).not.toThrow()
    })

    it('list their App IDs in EAS, each with its parent', () => {
      const options = resolveOptions({ ios }, { watch: true, widgets: true, watchWidgets: true })
      const [phone, watch] = widgetSpecs(options)
      const entries = withEasExtension({}, options).extra.eas.build.experimental.ios.appExtensions
      expect(entries.find((e: { targetName: string }) => e.targetName === 'DominevoWidgets')).toEqual({
        targetName: 'DominevoWidgets',
        bundleIdentifier: 'app.example.viewer.widgets',
        parentBundleIdentifier: 'app.example.viewer',
        entitlements: widgetEntitlements(options, phone),
      })
      expect(entries.find((e: { targetName: string }) => e.targetName === 'DominevoWatchWidgets')).toEqual({
        targetName: 'DominevoWatchWidgets',
        bundleIdentifier: 'app.example.viewer.watchkitapp.widgets',
        parentBundleIdentifier: 'app.example.viewer.watchkitapp',
        entitlements: widgetEntitlements(options, watch),
      })
      expect(entries).toHaveLength(5)
    })
  })
})
