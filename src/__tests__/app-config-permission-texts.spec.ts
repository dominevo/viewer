/**
 * planning#1317 — every permission text of the iPhone app exists in English and in Italian. The keys come from the
 * RESOLVED plist (after every config plugin ran), so a plugin that adds a text of its own, or keeps a generic default,
 * fails here. The files are written by the same Expo function the prebuild calls, on a throw-away project.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

const root = join(__dirname, '../..')
const require = createRequire(import.meta.url)

const Texts = z.record(z.string(), z.string())
const Resolved = z.object({
  locales: z.record(z.string(), z.object({ ios: Texts })),
  ios: z.object({ infoPlist: z.record(z.string(), z.unknown()) }),
})
type ResolvedConfig = z.infer<typeof Resolved>

/** What the build sees: read-only, nothing is written in the repository. */
const resolve = (): ResolvedConfig =>
  Resolved.parse(
    JSON.parse(
      execFileSync('npx', ['expo', 'config', '--type', 'introspect', '--json'], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      }),
    ),
  )

/** The plain texts of a plist. The precise-location dictionary is left out: the app never asks for it on its own. */
const usageTexts = (plist: Record<string, unknown>): Record<string, string> =>
  Texts.parse(Object.fromEntries(Object.entries(plist).filter(([key]) => /^NS.*UsageDescription$/.test(key))))

const projectDir = mkdtempSync(join(tmpdir(), 'permission-texts-'))
let config: ResolvedConfig
let english: Record<string, string>

beforeAll(() => {
  config = resolve()
  english = usageTexts(config.ios.infoPlist)
}, 120_000)

afterAll(() => rmSync(projectDir, { recursive: true, force: true }))

describe('the permission texts of the iPhone app', () => {
  it('covers the permissions the app declares', () => {
    expect(Object.keys(english)).toEqual(
      expect.arrayContaining([
        'NSCalendarsFullAccessUsageDescription',
        'NSCameraUsageDescription',
        'NSLocalNetworkUsageDescription',
        'NSLocationAlwaysAndWhenInUseUsageDescription',
        'NSLocationWhenInUseUsageDescription',
        'NSMicrophoneUsageDescription',
        'NSMotionUsageDescription',
        'NSPhotoLibraryAddUsageDescription',
        'NSPhotoLibraryUsageDescription',
        'NSSpeechRecognitionUsageDescription',
      ]),
    )
  })

  it('leaves no generic text of a library', () => {
    expect(Object.entries(english).filter(([, text]) => text.includes('$('))).toEqual([])
  })

  it('has the same English in the plist and in the English file', () => {
    expect(config.locales.en?.ios).toEqual(english)
  })

  it('has an Italian text of its own for every key', () => {
    const italian = config.locales.it?.ios ?? {}
    expect(Object.keys(italian).sort()).toEqual(Object.keys(english).sort())
    for (const [key, text] of Object.entries(italian)) {
      expect(text.trim(), key).not.toBe('')
      expect(text, key).not.toBe(english[key])
      expect(text, key).not.toContain('$(')
    }
  })

  it('writes one file per language into the app, and into no other target', async () => {
    mkdirSync(projectDir, { recursive: true })
    execFileSync('tar', ['-xzf', join(root, 'node_modules/expo/template.tgz'), '-C', projectDir])
    const projectRoot = join(projectDir, 'package')
    const { IOSConfig } = require('@expo/config-plugins')
    const project = IOSConfig.XcodeUtils.getPbxproj(projectRoot)
    const name: string = IOSConfig.XcodeUtils.getProjectName(projectRoot)
    await IOSConfig.Locales.setLocalesAsync({ name: 'x', slug: 'x', locales: config.locales }, { projectRoot, project })

    for (const language of ['en', 'it']) {
      const file = readFileSync(join(projectRoot, 'ios', name, 'Supporting', `${language}.lproj`, 'InfoPlist.strings'), 'utf8')
      for (const [key, text] of Object.entries(config.locales[language]?.ios ?? {})) {
        expect(file).toContain(`"${key}" = "${text}";`)
      }
    }
    expect(project.writeSync().match(/InfoPlist\.strings in Resources \*\/,/g)).toHaveLength(2)
  })
})
