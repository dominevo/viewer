import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const xcode = require('xcode')
const { addExtensionTarget } = require('../xcode-target')
const withShareTarget = require('../share')
const { withSendFilters } = withShareTarget
const { activationRule, resolveShareOptions, shareEntitlements, shareInfoPlist, shareSpec } = require('../share-options')

const config = { ios: { bundleIdentifier: 'app.example.viewer', appleTeamId: 'TEAM123456' }, scheme: 'example' }
const KIT = path.resolve(__dirname, '../../ios')

describe('share target options', () => {
  const options = resolveShareOptions(config, { appGroup: 'group.app.example.viewer' })

  it('names its own bundle id under the app and writes only the App Group entitlement', () => {
    expect(`${options.bundleIdentifier}.${shareSpec(options).bundleSuffix}`).toBe('app.example.viewer.ShareTarget')
    expect(shareEntitlements(options)).toEqual({ 'com.apple.security.application-groups': ['group.app.example.viewer'] })
  })

  it('accepts any file, image or movie (a counted rule, never TRUEPREDICATE) and carries the scheme and group for the extension', () => {
    const plist = shareInfoPlist(options)
    expect(plist.NSExtension.NSExtensionPointIdentifier).toBe('com.apple.share-services')
    expect(plist.NSExtension.NSExtensionAttributes.NSExtensionActivationRule).toEqual(activationRule())
    expect(Object.keys(activationRule())).toEqual(
      expect.arrayContaining(['NSExtensionActivationSupportsFileWithMaxCount', 'NSExtensionActivationSupportsImageWithMaxCount', 'NSExtensionActivationSupportsMovieWithMaxCount']),
    )
    expect(plist.ShareTargetScheme).toBe('example')
    expect(plist.PushKitAppGroup).toBe('group.app.example.viewer')
  })

  it('refuses a missing or malformed scheme', () => {
    expect(() => resolveShareOptions({ ios: config.ios }, {})).toThrow('scheme')
    expect(() => resolveShareOptions(config, { scheme: 'not a scheme' })).toThrow('scheme')
  })
})

describe('the share extension target in the project', () => {
  it('compiles only its own folder, and every Swift file there exists', () => {
    const spec = shareSpec(resolveShareOptions(config))
    expect(spec.folders).toEqual(['ShareExtension'])
    const swift = fs.readdirSync(path.join(KIT, 'ShareExtension')).filter((f) => f.endsWith('.swift'))
    expect(swift).toEqual(expect.arrayContaining(['ShareViewController.swift', 'ShareManifest.swift']))
  })

  it('adds an app extension target with its bundle id and sources, and a second run adds nothing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'share-'))
    const file = path.join(dir, 'project.pbxproj')
    fs.writeFileSync(
      file,
      `// !$*UTF8*$!
{ archiveVersion = 1; classes = {}; objectVersion = 46; objects = {
/* Begin PBXBuildFile section */
/* End PBXBuildFile section */
/* Begin PBXFileReference section */
/* End PBXFileReference section */
/* Begin PBXFrameworksBuildPhase section */
/* End PBXFrameworksBuildPhase section */
/* Begin PBXResourcesBuildPhase section */
/* End PBXResourcesBuildPhase section */
/* Begin PBXSourcesBuildPhase section */
/* End PBXSourcesBuildPhase section */
/* Begin PBXCopyFilesBuildPhase section */
/* End PBXCopyFilesBuildPhase section */
/* Begin XCBuildConfiguration section */
/* End XCBuildConfiguration section */
/* Begin PBXTargetDependency section */
/* End PBXTargetDependency section */
/* Begin PBXContainerItemProxy section */
/* End PBXContainerItemProxy section */
/* Begin PBXVariantGroup section */
/* End PBXVariantGroup section */
/* Begin PBXNativeTarget section */
 A1 /* App */ = {isa = PBXNativeTarget; buildConfigurationList = C1; buildPhases = (); buildRules = (); dependencies = (); name = App; productName = App; productType = "com.apple.product-type.application"; };
/* End PBXNativeTarget section */
/* Begin PBXProject section */
 P1 /* Project object */ = {isa = PBXProject; buildConfigurationList = C1; compatibilityVersion = "Xcode 3.2"; mainGroup = G1; targets = (A1 /* App */); attributes = {TargetAttributes = {A1 = {CreatedOnToolsVersion = 15.0;};};}; };
/* End PBXProject section */
/* Begin PBXGroup section */
 G1 = {isa = PBXGroup; children = (); sourceTree = "<group>"; };
/* End PBXGroup section */
/* Begin XCConfigurationList section */
 C1 /* list */ = {isa = XCConfigurationList; buildConfigurations = (); };
/* End XCConfigurationList section */
 };
 rootObject = P1; }
`,
    )
    const project = xcode.project(file)
    project.parseSync()
    const options = resolveShareOptions(config)
    const input = { options, spec: shareSpec(options), iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' }
    addExtensionTarget(project, input)
    const target = project.pbxTargetByName('ShareTarget') ?? project.pbxTargetByName('"ShareTarget"')
    expect(target).toBeTruthy()
    const refs = project.hash.project.objects.PBXFileReference
    const sources = Object.keys(refs).filter((k) => !k.endsWith('_comment')).map((k) => String(refs[k].path).replace(/"/g, ''))
    expect(sources).toEqual(expect.arrayContaining(['ShareViewController.swift', 'ShareManifest.swift']))
    expect(sources).not.toContain('NotificationService.swift')
    const before = Object.keys(project.hash.project.objects.PBXNativeTarget).length
    addExtensionTarget(project, input)
    expect(Object.keys(project.hash.project.objects.PBXNativeTarget).length).toBe(before)
  })
})

describe('Android send filters', () => {
  const send = (action: string, mime: string) => ({
    action: [{ $: { 'android:name': `android.intent.action.${action}` } }],
    category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
    data: [{ $: { 'android:mimeType': mime } }],
  })
  const names = (filters: { action: { $: Record<string, string> }[] }[]) => filters.map((f) => f.action[0]!.$['android:name'])

  it('adds SEND and SEND_MULTIPLE for any type next to the existing filters', () => {
    const launcher = { action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }] }
    const out = withSendFilters([launcher])
    expect(names(out)).toEqual(['android.intent.action.MAIN', 'android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE'])
    expect(out.slice(1).every((f: { data: { $: Record<string, string> }[] }) => f.data[0]!.$['android:mimeType'] === '*/*')).toBe(true)
  })

  it('is idempotent, and a SEND filter for one type does not count as one for any type', () => {
    const once = withSendFilters([])
    expect(withSendFilters(once)).toHaveLength(2)
    expect(names(withSendFilters([send('SEND', 'image/*')]))).toEqual(['android.intent.action.SEND', 'android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE'])
  })
})
