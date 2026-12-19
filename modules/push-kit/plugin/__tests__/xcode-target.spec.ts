import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { extensionSpecs, resolveOptions, watchSpec, widgetSpecs } from '../options'

const require = createRequire(import.meta.url)
const xcode = require('xcode')
const { addExtensionTarget, addWatchTarget } = require('../xcode-target')

const ios = { bundleIdentifier: 'app.example.viewer', appleTeamId: 'TEAM123456' }
const KIT = path.resolve(__dirname, '../../ios')

/** A fresh project the way a bare prebuild leaves it: an app target and nothing else. */
function minimalProject(dir: string) {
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
  return project
}

describe('the content extension target in the project', () => {
  const options = resolveOptions({ ios })
  const spec = extensionSpecs(options).find((s) => s.name === options.contentExtensionName)

  it('bundles the app icon PNG in the content extension Resources phase', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-'))
    const project = minimalProject(dir)
    addExtensionTarget(project, { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' })
    const objects = project.hash.project.objects
    const refs = objects.PBXFileReference
    const refKey = Object.keys(refs).find((k) => !k.endsWith('_comment') && [refs[k].path, refs[k].name].some((v: string) => v?.replace(/"/g, '') === 'PushKitAppIcon.png'))
    expect(refKey).toBeDefined()
    const target = project.pbxTargetByName(`"${options.contentExtensionName}"`)
    const built = target.buildPhases
      .map((p: { value: string }) => objects.PBXResourcesBuildPhase[p.value])
      .filter(Boolean)
      .flatMap((phase: { files: { value: string }[] }) => phase.files.map((f) => objects.PBXBuildFile[f.value].fileRef))
    expect(built).toContain(refKey)
  })

  it('puts the storyboard in ITS Resources phase, typed as a storyboard, in the generated group', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-'))
    const project = minimalProject(dir)
    addExtensionTarget(project, { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' })
    const objects = project.hash.project.objects
    const refs = objects.PBXFileReference
    const refKey = Object.keys(refs).find((k) => !k.endsWith('_comment') && [refs[k].path, refs[k].name].some((v: string) => v?.replace(/"/g, '') === 'MainInterface.storyboard'))
    expect(refKey).toBeDefined()
    expect(refs[refKey!].lastKnownFileType).toBe('file.storyboard')
    const target = project.pbxTargetByName(`"${options.contentExtensionName}"`)
    const phase = target.buildPhases
      .map((p: { value: string }) => objects.PBXResourcesBuildPhase[p.value])
      .find(Boolean)
    const built = phase.files.map((f: { value: string }) => objects.PBXBuildFile[f.value].fileRef)
    expect(built).toContain(refKey)
    const group = Object.values(objects.PBXGroup).find(
      (g) => typeof g === 'object' && (g as { name?: string }).name === options.contentExtensionName,
    ) as { children: { value: string }[] }
    expect(group.children.map((c) => c.value)).toContain(refKey)
  })

  it('compiles the generated icon catalog and its path reader in the content extension, as Core sources', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-'))
    const project = minimalProject(dir)
    addExtensionTarget(project, { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' })
    const objects = project.hash.project.objects
    const target = project.pbxTargetByName(`"${options.contentExtensionName}"`)
    const sources = target.buildPhases
      .map((p: { value: string }) => objects.PBXSourcesBuildPhase[p.value])
      .filter(Boolean)
      .flatMap((phase: { files: { value: string }[] }) => phase.files.map((f) => objects.PBXBuildFile[f.value].fileRef))
    const refs = objects.PBXFileReference
    const compiled = sources.map((ref: string) => String(refs[ref].path).replace(/"/g, ''))
    expect(compiled).toContain('CatalogIcons.generated.swift')
    expect(compiled).toContain('SVGPath.swift')
  })

  it('reuses a storyboard reference the project already has instead of throwing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-'))
    const project = minimalProject(dir)
    project.addFile('MainInterface.storyboard', project.getFirstProject().firstProject.mainGroup)
    expect(() =>
      addExtensionTarget(project, { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' }),
    ).not.toThrow()
    const objects = project.hash.project.objects
    const target = project.pbxTargetByName(`"${options.contentExtensionName}"`)
    const phase = target.buildPhases.map((p: { value: string }) => objects.PBXResourcesBuildPhase[p.value]).find(Boolean)
    expect(phase.files).toHaveLength(2) // the reused storyboard + the app icon
  })
  it('links UserNotificationsUI and UserNotifications explicitly in every configuration', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-'))
    const project = minimalProject(dir)
    addExtensionTarget(project, { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' })
    const configs = Object.values(project.pbxXCBuildConfigurationSection()).filter(
      (c) => typeof c === 'object' && (c as { buildSettings?: { PRODUCT_NAME?: string } }).buildSettings?.PRODUCT_NAME === `"${options.contentExtensionName}"`,
    ) as { buildSettings: { OTHER_LDFLAGS?: string[] } }[]
    expect(configs.length).toBeGreaterThanOrEqual(2)
    for (const config of configs) {
      const flags = (config.buildSettings.OTHER_LDFLAGS ?? []).map((f) => f.replace(/"/g, ''))
      expect(flags).toEqual(expect.arrayContaining(['-framework', 'UserNotificationsUI', 'UserNotifications']))
      expect(flags[0]).toBe('$(inherited)')
    }
  })
})

describe('the watch app target in the project', () => {
  const options = resolveOptions({ ios }, { watch: true })
  const spec = watchSpec(options)

  function build() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-watch-'))
    const project = minimalProject(dir)
    addWatchTarget(project, { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' })
    return project
  }

  it('is a watchOS target with the companion-derived bundle id, compiling the Watch sources', () => {
    const project = build()
    const objects = project.hash.project.objects
    const target = project.pbxTargetByName(`"${options.watchName}"`)
    expect(target).toBeTruthy()
    const configs = Object.values(project.pbxXCBuildConfigurationSection()).filter(
      (c) => typeof c === 'object' && (c as { buildSettings?: { PRODUCT_NAME?: string } }).buildSettings?.PRODUCT_NAME === `"${options.watchName}"`,
    ) as { buildSettings: Record<string, string> }[]
    expect(configs).toHaveLength(2)
    for (const config of configs) {
      expect(config.buildSettings.SDKROOT).toBe('watchos')
      expect(config.buildSettings.PRODUCT_BUNDLE_IDENTIFIER).toBe('"app.example.viewer.watchkitapp"')
      expect(config.buildSettings.WATCHOS_DEPLOYMENT_TARGET).toBe('11.0')
    }
    const sources = target.buildPhases.map((p: { value: string }) => objects.PBXSourcesBuildPhase[p.value]).find(Boolean)
    expect(sources.files.length).toBeGreaterThan(0)
    const catalog = Object.values(objects.PBXFileReference).find(
      (r) => typeof r === 'object' && String((r as { path?: string }).path).includes('Assets.xcassets'),
    ) as { lastKnownFileType: string }
    expect(catalog.lastKnownFileType).toBe('folder.assetcatalog')
    expect(configs.every((c) => c.buildSettings.ASSETCATALOG_COMPILER_APPICON_NAME === 'AppIcon')).toBe(true)
  })

  it('bundles the probe media as resources of the watch target and no other', () => {
    const project = build()
    const objects = project.hash.project.objects
    const target = project.pbxTargetByName(`"${options.watchName}"`)
    const resources = target.buildPhases.map((p: { value: string }) => objects.PBXResourcesBuildPhase[p.value]).find(Boolean)
    const names = resources.files.map((f: { comment: string }) => f.comment.split(' ')[0]).sort()
    expect(names).toEqual(expect.arrayContaining(['probe-anim.gif', 'probe-clip.m4a', 'probe-clip.mp4', 'probe-tone-opus.caf']))
  })

  it('localizes InfoPlist.strings as a variant group of the watch Resources phase only', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-watch-'))
    const project = minimalProject(dir)
    const localized = { en: { NSMicrophoneUsageDescription: 'x' }, it: { NSMicrophoneUsageDescription: 'y' } }
    addWatchTarget(project, { options, spec: { ...spec, localizedInfoPlist: localized }, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' })
    const objects = project.hash.project.objects
    const variant = Object.values(objects.PBXVariantGroup).find((g) => typeof g === 'object') as { name: string; children: { comment: string }[] }
    expect(String(variant.name)).toContain('InfoPlist.strings')
    expect(variant.children.map((c) => c.comment).sort()).toEqual(['InfoPlist.strings', 'InfoPlist.strings'])
    const refs = Object.values(objects.PBXFileReference).filter((r) => typeof r === 'object' && String((r as { path?: string }).path).includes('.lproj')) as { name: string }[]
    expect(refs.map((r) => r.name).sort()).toEqual(['en', 'it'])
    const watch = project.pbxTargetByName(`"${options.watchName}"`)
    const phase = (target: { buildPhases: { value: string }[] }) => target.buildPhases.map((p) => objects.PBXResourcesBuildPhase[p.value]).find(Boolean)
    const names = (target: { buildPhases: { value: string }[] }) => (phase(target)?.files ?? []).map((f: { comment: string }) => f.comment)
    expect(names(watch).some((c: string) => c.startsWith('InfoPlist.strings'))).toBe(true)
    expect(names(objects.PBXNativeTarget.A1).some((c: string) => c.startsWith('InfoPlist.strings'))).toBe(false)
  })

  it('is embedded in the iOS app through the Watch content phase', () => {
    const project = build()
    const objects = project.hash.project.objects
    const app = objects.PBXNativeTarget.A1
    const phases = app.buildPhases.map((p: { value: string }) => objects.PBXCopyFilesBuildPhase[p.value]).filter(Boolean)
    const embed = phases.find((p: { name: string }) => String(p.name).replace(/"/g, '') === 'Embed Watch Content')
    expect(embed).toBeDefined()
    expect(embed.dstSubfolderSpec).toBe(16)
    expect(embed.dstPath).toBe('"$(CONTENTS_FOLDER_PATH)/Watch"')
    expect(embed.files).toHaveLength(1)
  })

  it('adds exactly one target and one embed phase when run again on the written, re-parsed project', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-watch-'))
    const first = minimalProject(dir)
    const input = { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' }
    addWatchTarget(first, input)
    const file = path.join(dir, 'project.pbxproj')
    fs.writeFileSync(file, first.writeSync())
    const second = xcode.project(file)
    second.parseSync()
    addWatchTarget(second, input)
    const objects = second.hash.project.objects
    const unquote = (v: unknown) => String(v).replace(/"/g, '')
    const targets = Object.entries(objects.PBXNativeTarget).filter(
      ([k, t]) => !k.endsWith('_comment') && unquote((t as { name: string }).name) === options.watchName,
    )
    expect(targets).toHaveLength(1)
    const embeds = Object.entries(objects.PBXCopyFilesBuildPhase).filter(
      ([k, p]) => !k.endsWith('_comment') && unquote((p as { name: string }).name) === 'Embed Watch Content',
    )
    expect(embeds).toHaveLength(1)
  })
})

describe('the widget extension targets in the project', () => {
  const options = resolveOptions({ ios }, { watch: true, widgets: true, watchWidgets: true })
  const [phoneSpec, watchSpecWidgets] = widgetSpecs(options)
  const watch = watchSpec(options)
  const unquote = (v: unknown) => String(v).replace(/"/g, '')

  function input(dir: string, spec: unknown) {
    return { options, spec, iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' }
  }
  function build() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-widgets-'))
    const project = minimalProject(dir)
    addWatchTarget(project, input(dir, watch))
    addExtensionTarget(project, input(dir, phoneSpec))
    addExtensionTarget(project, input(dir, watchSpecWidgets))
    return { project, dir }
  }
  function settingsOf(project: ReturnType<typeof minimalProject>, name: string) {
    return Object.values(project.pbxXCBuildConfigurationSection()).filter(
      (c) => typeof c === 'object' && (c as { buildSettings?: { PRODUCT_NAME?: string } }).buildSettings?.PRODUCT_NAME === `"${name}"`,
    ) as { buildSettings: Record<string, string> }[]
  }
  /** Names of the products embedded by the "Copy Files" phases of one target. */
  function embeddedIn(project: ReturnType<typeof minimalProject>, targetKey: string) {
    const objects = project.hash.project.objects
    const target = objects.PBXNativeTarget[targetKey]
    return target.buildPhases
      .map((p: { value: string }) => objects.PBXCopyFilesBuildPhase?.[p.value])
      .filter(Boolean)
      .flatMap((phase: { files: { comment: string }[] }) => phase.files.map((f) => f.comment.split(' ')[0]))
  }
  function keyOf(project: ReturnType<typeof minimalProject>, name: string) {
    const targets = project.hash.project.objects.PBXNativeTarget
    return Object.keys(targets).find((k) => !k.endsWith('_comment') && unquote(targets[k].name) === name)!
  }

  it('gives each target its bundle id, SDK and deployment target', () => {
    const { project } = build()
    const phone = settingsOf(project, options.widgetsName)
    const wrist = settingsOf(project, options.watchWidgetsName)
    expect(phone).toHaveLength(2)
    expect(wrist).toHaveLength(2)
    for (const c of phone) {
      expect(c.buildSettings.PRODUCT_BUNDLE_IDENTIFIER).toBe('"app.example.viewer.widgets"')
      expect(c.buildSettings.IPHONEOS_DEPLOYMENT_TARGET).toBe('18.0')
      expect(c.buildSettings.SDKROOT).toBeUndefined()
      expect(c.buildSettings.CODE_SIGN_ENTITLEMENTS).toBe('"DominevoWidgets/DominevoWidgets.entitlements"')
    }
    for (const c of wrist) {
      expect(c.buildSettings.PRODUCT_BUNDLE_IDENTIFIER).toBe('"app.example.viewer.watchkitapp.widgets"')
      expect(c.buildSettings.SDKROOT).toBe('watchos')
      expect(c.buildSettings.WATCHOS_DEPLOYMENT_TARGET).toBe('11.0')
      expect(c.buildSettings.IPHONEOS_DEPLOYMENT_TARGET).toBeUndefined()
    }
  })

  it('embeds the iOS widgets in the iOS app and the watch widgets in the WATCH app only', () => {
    const { project } = build()
    const app = embeddedIn(project, 'A1')
    expect(app).toContain('DominevoWidgets.appex')
    expect(app).not.toContain('DominevoWatchWidgets.appex')
    const inWatch = embeddedIn(project, keyOf(project, options.watchName))
    expect(inWatch).toEqual(['DominevoWatchWidgets.appex'])
  })

  it('makes the watch widgets a dependency of the watch app, not of the iOS app', () => {
    const { project } = build()
    const objects = project.hash.project.objects
    const wrist = keyOf(project, options.watchWidgetsName)
    const watchDeps = objects.PBXNativeTarget[keyOf(project, options.watchName)].dependencies.map(
      (d: { value: string }) => objects.PBXTargetDependency[d.value].target,
    )
    const appDeps = objects.PBXNativeTarget.A1.dependencies.map((d: { value: string }) => objects.PBXTargetDependency[d.value].target)
    expect(watchDeps).toContain(wrist)
    expect(appDeps).not.toContain(wrist)
  })

  it('compiles its own Swift folders: the phone widget one, the watch widget the shared core too', () => {
    const { project } = build()
    const objects = project.hash.project.objects
    const sourceNames = (name: string) => {
      const target = objects.PBXNativeTarget[keyOf(project, name)]
      const phase = target.buildPhases.map((p: { value: string }) => objects.PBXSourcesBuildPhase[p.value]).find(Boolean)
      return phase.files.map((f: { comment: string }) => f.comment.split(' ')[0])
    }
    // The design widget draws with the shared palette and catalog icons: Core and the renderer compile in too. The list
    // is exactly the .swift files of its three folders (a stray file, or a folder that did not compile in, fails here).
    const [phone] = widgetSpecs(options)
    const phoneFolders = ['Core', 'WatchCore', 'WidgetViews', 'Widgets']
    expect(phone.folders).toEqual(phoneFolders)
    const onDisk = phoneFolders.flatMap((folder) => fs.readdirSync(path.join(KIT, folder)).filter((f) => f.endsWith('.swift')))
    expect(sourceNames(options.widgetsName).sort()).toEqual(onDisk.sort())
    expect(onDisk).toEqual(expect.arrayContaining(['DominevoWidgets.swift', 'DominevoDesignWidget.swift', 'WidgetDesignView.swift']))
    const wrist = sourceNames(options.watchWidgetsName)
    // The complication reads the app's request builders and decoders: WatchCore, and Core under it, compile in too.
    expect(wrist).toEqual(
      expect.arrayContaining(['DominevoWatchWidgets.swift', 'DeviceComplication.swift', 'WatchWidgetHub.swift', 'WatchTiles.swift', 'WatchComplications.swift', 'NativeText.swift']),
    )
    // The watch APP's own files stay out of the extension.
    expect(wrist).not.toContain('WatchHub.swift')
    expect(wrist).not.toContain('DominevoWatchApp.swift')
  })

  it('compiles an asset catalog into the watch widget only', () => {
    const { project } = build()
    const objects = project.hash.project.objects
    const resourcesOf = (name: string) => {
      const target = objects.PBXNativeTarget[keyOf(project, name)]
      return target.buildPhases
        .map((p: { value: string }) => objects.PBXResourcesBuildPhase?.[p.value])
        .filter(Boolean)
        .flatMap((phase: { files: { comment: string }[] }) => phase.files.map((f) => f.comment.split(' ')[0]))
    }
    expect(resourcesOf(options.watchWidgetsName)).toContain('WidgetAssets.xcassets')
    expect(resourcesOf(options.widgetsName)).not.toContain('WidgetAssets.xcassets')
    // The watch app keeps its own catalog.
    expect(resourcesOf(options.watchName)).toContain('Assets.xcassets')
  })

  it('localizes the intent parameter titles as Localizable.strings of the watch widget only', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-widget-strings-'))
    const project = minimalProject(dir)
    addWatchTarget(project, input(dir, watch))
    addExtensionTarget(project, input(dir, phoneSpec))
    const localizedStrings = { en: { Device: 'Device' }, it: { Device: 'Dispositivo' } }
    addExtensionTarget(project, input(dir, { ...watchSpecWidgets, localizedStrings }))
    const objects = project.hash.project.objects
    const resourcesOf = (name: string) => {
      const target = objects.PBXNativeTarget[keyOf(project, name)]
      return target.buildPhases
        .map((p: { value: string }) => objects.PBXResourcesBuildPhase?.[p.value])
        .filter(Boolean)
        .flatMap((phase: { files: { comment: string }[] }) => phase.files.map((f) => f.comment.split(' ')[0]))
    }
    expect(resourcesOf(options.watchWidgetsName)).toContain('Localizable.strings')
    expect(resourcesOf(options.widgetsName)).not.toContain('Localizable.strings')
    expect(resourcesOf(options.watchName)).not.toContain('Localizable.strings')
    const refs = Object.values(objects.PBXFileReference).filter(
      (r) => typeof r === 'object' && String((r as { path?: string }).path).includes('Localizable.strings'),
    ) as { name: string }[]
    expect(refs.map((r) => r.name).sort()).toEqual(['en', 'it'])
  })

  it('gives each target that carries a Localizable.strings table its own variant group with en and it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-two-strings-'))
    const project = minimalProject(dir)
    addWatchTarget(project, input(dir, watch))
    const localizedStrings = { en: { Device: 'Device' }, it: { Device: 'Dispositivo' } }
    addExtensionTarget(project, input(dir, { ...phoneSpec, localizedStrings }))
    addExtensionTarget(project, input(dir, { ...watchSpecWidgets, localizedStrings }))
    const objects = project.hash.project.objects
    for (const name of [options.widgetsName, options.watchWidgetsName]) {
      const target = objects.PBXNativeTarget[keyOf(project, name)]
      const built = target.buildPhases
        .map((p: { value: string }) => objects.PBXResourcesBuildPhase?.[p.value])
        .filter(Boolean)
        .flatMap((phase: { files: { value: string }[] }) => phase.files.map((f) => objects.PBXBuildFile[f.value].fileRef))
      const variants = built
        .map((ref: string) => objects.PBXVariantGroup[ref])
        .filter((v: { name?: string } | undefined) => v && String(v.name).includes('Localizable.strings'))
      expect(variants).toHaveLength(1)
      const languages = variants[0].children.map((c: { value: string }) => objects.PBXFileReference[c.value].name).sort()
      expect(languages).toEqual(['en', 'it'])
    }
  })

  it('gives the watch widget the keychain entitlement file path of its own target', () => {
    const { project } = build()
    for (const c of settingsOf(project, options.watchWidgetsName)) {
      expect(c.buildSettings.CODE_SIGN_ENTITLEMENTS).toBe('"DominevoWatchWidgets/DominevoWatchWidgets.entitlements"')
    }
  })

  it('adds nothing on a second run over the written, re-parsed project', () => {
    const { project, dir } = build()
    const file = path.join(dir, 'project.pbxproj')
    fs.writeFileSync(file, project.writeSync())
    const second = xcode.project(file)
    second.parseSync()
    addExtensionTarget(second, input(dir, phoneSpec))
    addExtensionTarget(second, input(dir, watchSpecWidgets))
    const objects = second.hash.project.objects
    for (const name of [options.widgetsName, options.watchWidgetsName]) {
      const targets = Object.entries(objects.PBXNativeTarget).filter(
        ([k, t]) => !k.endsWith('_comment') && unquote((t as { name: string }).name) === name,
      )
      expect(targets).toHaveLength(1)
    }
    expect(embeddedIn(second, 'A1').filter((n: string) => n === 'DominevoWidgets.appex')).toHaveLength(1)
    expect(embeddedIn(second, keyOf(second, options.watchName))).toEqual(['DominevoWatchWidgets.appex'])
    expect(fs.readFileSync(file, 'utf8')).toBe(second.writeSync())
  })

  it('adds no widget target, file or text when the widgets are off', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-off-'))
    const project = minimalProject(dir)
    const off = resolveOptions({ ios }, { watch: true })
    expect(widgetSpecs(off)).toEqual([])
    addWatchTarget(project, { options: off, spec: watchSpec(off), iosRoot: dir, kitIosDir: KIT, version: '1.0.0', buildNumber: '1' })
    expect(project.writeSync()).not.toMatch(/Widgets/)
  })
})
