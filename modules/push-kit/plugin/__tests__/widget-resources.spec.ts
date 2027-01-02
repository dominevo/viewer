import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { shortcutWidgetLocalizedStrings, attentionWidgetLocalizedStrings, calendarUsageInfoPlist, calendarWidgetLocalizedStrings, designWidgetLocalizedStrings, devicesWidgetLocalizedStrings, iosWidgetLocalizedStrings, resolveOptions, weatherWidgetLocalizedStrings, widgetLocalizedStrings, widgetSpecs } from '../options'

const { writeWidgetStrings } = createRequire(import.meta.url)('../index')

const ios = { bundleIdentifier: 'app.example.viewer', appleTeamId: 'TEAM123456' }
const ROOT = path.resolve(__dirname, '../../../..')
const catalogs = Object.fromEntries(
  ['en', 'it'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${l}.json`), 'utf8'))]),
)

describe('the watch widget resources', () => {
  const options = resolveOptions({ ios }, { watch: true, watchWidgets: true })

  it('offers no complication that only opens the app, and carries no picture for one', () => {
    const watchWidgets = path.join(ROOT, 'modules/push-kit/ios/WatchWidgets')
    const source = fs.readdirSync(watchWidgets).map((file) => fs.readFileSync(path.join(watchWidgets, file), 'utf8')).join('\n')
    expect(source).not.toMatch(/Launcher|DominevoMark/)
    expect(widgetSpecs(options).some((spec) => 'assetCatalog' in spec)).toBe(false)
  })

  it('translates every App Intents title literal of the widget, keyed by its English text', () => {
    const strings = widgetLocalizedStrings(catalogs)
    expect(Object.keys(strings)).toEqual(['en', 'it'])
    // The App Intents metadata processor accepts only literals here (a computed title fails the archive), so the
    // literals the source spells are exactly the table's keys: none untranslated, none missing from the source.
    const source = [
      'DeviceComplication.swift',
      'TalkComplication.swift',
      'RunningComplication.swift',
      'CalendarComplication.swift',
      'DesignComplication.swift',
    ]
      .map((file) => fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/WatchWidgets', file), 'utf8'))
      .join('\n')
    const literalSite =
      /(?:title: |TypeDisplayRepresentation = |LocalizedStringResource = |IntentDescription\(|\.(?:open|show)\w+: )"([^"\\]+)"/g
    const literals = new Set([...source.matchAll(literalSite)].map((m) => m[1]))
    expect([...literals].sort()).toEqual(Object.keys(strings.en).sort())
    expect(strings.it.Device).toBe('Dispositivo')
    expect(strings.it.Target).toBe('Destinatario')
    expect(strings.it['When tapped']).not.toBe('When tapped')
    expect(strings.it['Open the app']).not.toBe('Open the app')
    // The complications have no intent: the calendars they read are the app's global choice (planning#1408).
    expect(strings.en).not.toHaveProperty('Hub calendars')
    expect(
      fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/WatchWidgets/CalendarComplication.swift'), 'utf8'),
    ).not.toContain('WidgetConfigurationIntent')
  })

  it('translates every literal of the design widget, keyed by its English text', () => {
    const strings = designWidgetLocalizedStrings(catalogs)
    const source = ['DominevoDesignWidget.swift', 'DesignSystemWidget.swift']
      .map((file) => fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/Widgets', file), 'utf8'))
      .join('\n')
    const literalSite =
      /(?:title: |TypeDisplayRepresentation = |LocalizedStringResource = |IntentDescription\(|configurationDisplayName\(|\.description\()"([^"\\]+)"/g
    const literals = new Set([...source.matchAll(literalSite)].map((m) => m[1]))
    expect([...literals].sort()).toEqual(Object.keys(strings.en).sort())
    expect(strings.it['Dominevo widget']).not.toBe('Dominevo widget')
    expect(() => designWidgetLocalizedStrings({ en: {}, it: {} })).toThrow(/native\.widget\.intent/)
  })

  it('translates every literal of the calendar widget, keyed by its English text', () => {
    const strings = calendarWidgetLocalizedStrings(catalogs)
    // The lock-screen calendar widget (no parameters) is hosted by the same extension and shares the table.
    const source = ['DominevoCalendarWidget.swift', 'DominevoCalendarLockWidget.swift']
      .map((file) => fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/Widgets', file), 'utf8'))
      .join('\n')
    const literalSite =
      /(?:@Parameter\(title: |TypeDisplayRepresentation = |LocalizedStringResource = |configurationDisplayName\(|\.description\(|\.\w+: )"([A-Za-z][^"\\]*)"/g
    const literals = new Set([...source.matchAll(literalSite)].map((m) => m[1]))
    // Every literal the source spells is a row; the rows the source does not spell are none.
    for (const literal of literals) expect(Object.keys(strings.en)).toContain(literal)
    for (const row of Object.keys(strings.en)) expect(source).toContain(`"${row}"`)
    expect(strings.it.Month).toBe('Mese')
    expect(() => calendarWidgetLocalizedStrings({ en: {}, it: {} })).toThrow(/native\.widget\.intent/)
  })

  it('translates every literal of the devices intents, keyed by its English text', () => {
    const strings = devicesWidgetLocalizedStrings(catalogs)
    // The command intents and the three widgets (their names, descriptions, parameters and enum cases) share one table.
    const source = ['DominevoDevicesWidget.swift', 'DominevoDevicesWidgets.swift', 'DominevoGridLayout.swift', 'DominevoDeviceValues.swift']
      .map((file) => fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/Widgets', file), 'utf8'))
      .join('\n')
    const literalSite =
      /(?:@Parameter\(title: |title: |description: |TypeDisplayRepresentation = |LocalizedStringResource = |IntentDescription\(|configurationDisplayName\(|\.description\(|\.\w+: )"([A-Za-z0-9][^"\\]*)"/g
    const literals = new Set([...source.matchAll(literalSite)].map((m) => m[1]))
    // "Background" is the calendar's own option, translated by its table; the devices widgets have no Accent.
    const calendarRows = Object.keys(calendarWidgetLocalizedStrings(catalogs).en)
    expect([...literals].filter((literal) => !calendarRows.includes(literal) || literal in strings.en).sort()).toEqual(
      Object.keys(strings.en).sort(),
    )
    expect([...literals].filter((literal) => !(literal in strings.en))).toEqual(["Background"])
    for (const word of ['Devices grid', 'Devices list', 'Compact', 'Extended', 'Squares', 'Automatic', 'Values shown', 'Value shown', 'Value']) {
      expect(strings.it[word]).not.toBe(word)
    }
    // A density's case name is what a placed widget has stored (planning#1572): it keeps its value, and only its title says the
    // format it draws. The default stays the value the widgets were placed with.
    expect(source).toContain('case extended, wide, compact')
    expect(source).toContain('.extended: "Compact", .wide: "Extended", .compact: "Squares"')
    expect(source).toMatch(/@Parameter\(title: "Density", default: \.extended\)/)
    // Chart and period come back with their data (phase 5): no row for them meanwhile.
    for (const word of ['Chart', 'Period', '6 hours', '24 hours', '7 days']) expect(strings.en).not.toHaveProperty(word)
    expect(strings.it['Run a device command']).not.toBe('Run a device command')
    expect(strings.it['Run a locked device command']).not.toBe('Run a locked device command')
    expect(() => devicesWidgetLocalizedStrings({ en: {}, it: {} })).toThrow(/native\.widget\.intent/)
  })

  it('translates every literal of the "To fix" widget, keyed by its English text', () => {
    const strings = attentionWidgetLocalizedStrings(catalogs)
    const source = fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/Widgets/DominevoAttentionWidget.swift'), 'utf8')
    const literalSite =
      /(?:@Parameter\(title: |title: |description: |TypeDisplayRepresentation = |LocalizedStringResource = |IntentDescription\(|configurationDisplayName\(|\.description\(|\.\w+: )"([A-Za-z0-9][^"\\]*)"/g
    const literals = new Set([...source.matchAll(literalSite)].map((m) => m[1]))
    // "Server" with its description and "Background" are the devices' and the calendar's, translated by their tables.
    const shared = [...Object.keys(devicesWidgetLocalizedStrings(catalogs).en), ...Object.keys(calendarWidgetLocalizedStrings(catalogs).en)]
    expect([...literals].filter((literal) => !shared.includes(literal) || literal in strings.en).sort()).toEqual(Object.keys(strings.en).sort())
    expect([...literals].filter((literal) => !(literal in strings.en)).sort()).toEqual(
      ['Background', 'Server', 'Which server the widget reads. Unset: the one the app uses.'].sort(),
    )
    for (const word of ['To fix', 'Show', 'Everything to fix', 'Batteries', 'Offline', 'Battery low below', 'As in notifications']) {
      expect(strings.it[word]).not.toBe(word)
    }
    expect(strings.it['To fix']).toBe('Da sistemare')
    // A case name is what a placed widget has stored: the words `AttentionWidgetChoice` reads.
    expect(source).toContain('case all, batteries, consumables, offline, summary, cluster, recordings, storage')
    expect(source).toContain('case automatic, p10, p15, p20, p25, p30, p40, p50')
    // The whole extension's table carries them, and no English text is translated two ways across the widgets.
    const all = iosWidgetLocalizedStrings(catalogs)
    for (const [english, italian] of Object.entries(strings.it)) expect(all.it[english]).toBe(italian)
    expect(() => attentionWidgetLocalizedStrings({ en: {}, it: {} })).toThrow(/native\.widget\.intent/)
  })

  it('translates every literal of the app shortcut widgets, keyed by its English text', () => {
    const strings = shortcutWidgetLocalizedStrings(catalogs)
    const source = fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/Widgets/DominevoAppShortcutWidget.swift'), 'utf8')
    const literalSite =
      /(?:@Parameter\(title: |title: |description: |TypeDisplayRepresentation = |LocalizedStringResource = |IntentDescription\(|configurationDisplayName\(|\.description\(|\.\w+: )"([A-Za-z0-9][^"\\]*)"/g
    const literals = new Set([...source.matchAll(literalSite)].map((m) => m[1]))
    expect([...literals].filter((literal) => literal in strings.en).sort()).toEqual(Object.keys(strings.en).sort())
    // "Server" with its description, "Background" and "System" are the devices' and the calendar's, translated by their tables.
    expect([...literals].filter((literal) => !(literal in strings.en)).sort()).toEqual(
      ['Background', 'Server', 'System', 'Which server the widget reads. Unset: the one the app uses.'].sort(),
    )
    expect(strings.it.Shortcut).toBe('Scorciatoia')
    expect(strings.it['My apps']).toBe('Le mie app')
    expect(strings.it['App colour']).not.toBe('App colour')
    // A case name is what a placed widget has stored.
    expect(source).toContain('case system, app')
    const all = iosWidgetLocalizedStrings(catalogs)
    for (const [english, italian] of Object.entries(strings.it)) expect(all.it[english]).toBe(italian)
    for (const shared of ['Background', 'Server', 'System']) expect(all.it[shared]).toBeTruthy()
    expect(() => shortcutWidgetLocalizedStrings({ en: {}, it: {} })).toThrow(/native\.widget\.intent/)
  })

  it('translates every literal of the widgets that show the weather, keyed by its English text', () => {
    const strings = weatherWidgetLocalizedStrings(catalogs)
    const source = fs.readdirSync(path.join(ROOT, 'modules/push-kit/ios/Widgets'))
      .filter((file) => ['DominevoTwoDaysWidget.swift', 'DominevoWeatherWidget.swift'].includes(file))
      .map((file) => fs.readFileSync(path.join(ROOT, 'modules/push-kit/ios/Widgets', file), 'utf8'))
      .join('\n')
    const literalSite =
      /(?:@Parameter\(title: |TypeDisplayRepresentation = |LocalizedStringResource = |IntentDescription\(|configurationDisplayName\(|\.description\()"([^"\\]+)"/g
    const literals = new Set([...source.matchAll(literalSite)].map((m) => m[1]))
    // The two calendar parameters are the calendar widget's, translated by its table.
    const calendarRows = Object.keys(calendarWidgetLocalizedStrings(catalogs).en)
    expect([...literals].filter((literal) => !calendarRows.includes(literal)).sort()).toEqual(Object.keys(strings.en).sort())
    for (const row of Object.keys(strings.en)) {
      expect(strings.it[row]).not.toBe(row)
      expect(iosWidgetLocalizedStrings(catalogs).it[row]).toBe(strings.it[row])
    }
    expect(() => weatherWidgetLocalizedStrings({ en: {}, it: {} })).toThrow(/native\.widget\.intent/)
  })

  it('merges the devices rows into the iOS extension table', () => {
    const merged = iosWidgetLocalizedStrings(catalogs)
    expect(merged.it['Run a device command']).toBe(devicesWidgetLocalizedStrings(catalogs).it['Run a device command'])
  })

  it('merges the calendar rows into the iOS extension table without losing the design rows', () => {
    const merged = iosWidgetLocalizedStrings(catalogs)
    expect(merged.it['Dominevo widget']).toBe(designWidgetLocalizedStrings(catalogs).it['Dominevo widget'])
    expect(merged.it.Today).toBe('Oggi')
  })

  it('carries the calendar permission text, and refuses a catalog without it', () => {
    expect(calendarUsageInfoPlist(catalogs).NSCalendarsFullAccessUsageDescription).toMatch(/calendar/i)
    expect(() => calendarUsageInfoPlist({ en: {} })).toThrow(/accessUsage/)
  })

  it('refuses a missing key and one English text translated two ways', () => {
    expect(() => widgetLocalizedStrings({ en: {}, it: {} })).toThrow(/parameterDevice/)
    const clash = structuredClone(catalogs)
    clash.it.native.watch.complication.deviceTypeName = 'Apparecchio'
    expect(() => widgetLocalizedStrings(clash)).toThrow(/two ways/)
  })

  it('writes one Localizable.strings per language', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushkit-widget-strings-'))
    writeWidgetStrings(dir, widgetLocalizedStrings(catalogs))
    expect(fs.readFileSync(path.join(dir, 'it.lproj/Localizable.strings'), 'utf8')).toContain('"Device" = "Dispositivo";')
    expect(fs.readFileSync(path.join(dir, 'en.lproj/Localizable.strings'), 'utf8')).toContain('"When tapped" = "When tapped";')
  })
})
