import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const lib = createRequire(import.meta.url)('../native-release.js') as {
  releaseTag: (v: string) => string
  bumpNativeConfig: (s: string, v: string) => { config: string; buildNumber: number; versionCode: number }
  nativeReleaseJson: (o: { version: string; buildNumber: number; storeAppId: string; publishedAt: string }) => string
}

const source = `export default {
  version: require("./package.json").version,
  runtimeVersion: "0.1.2",
  ios: { buildNumber: "3" },
  android: { versionCode: 2 },
}`

describe('native release helpers', () => {
  it('moves runtimeVersion, buildNumber and versionCode together and leaves the rest alone', () => {
    const out = lib.bumpNativeConfig(source, '0.1.3')
    expect(out.buildNumber).toBe(4)
    expect(out.versionCode).toBe(3)
    expect(out.config).toContain('runtimeVersion: "0.1.3"')
    expect(out.config).toContain('buildNumber: "4"')
    expect(out.config).toContain('versionCode: 3')
    expect(out.config).toContain('version: require("./package.json").version')
  })

  it('refuses a config missing one of the pins instead of bumping half of them', () => {
    expect(() => lib.bumpNativeConfig('runtimeVersion: "1.0.0", versionCode: 2', '1.0.1')).toThrow(/not found/)
    expect(() => lib.bumpNativeConfig('runtimeVersion: "1.0.0", buildNumber: "2"', '1.0.1')).toThrow(/not found/)
  })

  it('names the tag the workflow listens for', () => {
    expect(lib.releaseTag('0.1.3')).toBe('beta-0.1.3')
  })

  it('writes native-release.json with the build number as a number and the runtime pinned to the version', () => {
    const json = JSON.parse(lib.nativeReleaseJson({ version: '0.1.3', buildNumber: 4, storeAppId: '1', publishedAt: 'x' }))
    expect(json).toEqual({
      version: '0.1.3',
      buildNumber: 4,
      runtimeVersion: '0.1.3',
      channel: 'testflight',
      publishedAt: 'x',
      storeAppId: '1',
    })
  })
})
