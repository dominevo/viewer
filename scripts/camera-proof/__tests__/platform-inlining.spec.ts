import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

import { PLATFORMS, transformOwn } from '../build.mjs'

const dir = mkdtempSync(join(tmpdir(), 'camera-proof-'))
const file = join(dir, 'sample.ts')
writeFileSync(file, `import { Platform } from 'react-native'
export const os = Platform.OS
export const picked = Platform.select({ web: 'pick-web', ios: 'pick-ios', android: 'pick-android' })
export const env = process.env.EXPO_OS
`)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the platform a bundle is built for', () => {
  it('has a build for each platform the app runs on', () => {
    expect(PLATFORMS).toEqual(['ios', 'android', 'web'])
  })

  it.each(['ios', 'android', 'web'])('is the one its %s code asks about', (platform) => {
    const code: string = transformOwn(file, platform)
    expect(code).toMatch(new RegExp(`os = ["']${platform}["']`))
    expect(code).toMatch(new RegExp(`env = ["']${platform}["']`))
    expect(code).toContain(`pick-${platform}`)
    for (const other of PLATFORMS) if (other !== platform) expect(code).not.toContain(`pick-${other}`)
  })

  it('leaves react-native to the host on the web', () => {
    writeFileSync(file, `import { View } from 'react-native'\nexport const V = View\n`)
    expect(transformOwn(file, 'web')).not.toContain('react-native-web')
  })
})
