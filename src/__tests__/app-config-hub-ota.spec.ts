/**
 * Updates from the hub (planning#821) lives in three native places that nothing
 * else notices when one goes missing: the signing config, the scope-key plugin
 * and the expo-updates patch that keeps the embedded bundle as the floor.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../..')
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8')

describe('hub OTA wiring', () => {
  const config = read('app.config.ts')

  it('production builds embed the public certificate and require signed updates', () => {
    expect(config).toContain('codeSigningCertificate: "./certs/certificate.pem"')
    expect(config).toContain('codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" }')
    expect(config).toContain('disableAntiBrickingMeasures: true')
    expect(config).toContain('process.env.APP_VARIANT === "production"')
  })

  it('the certificate is public and is not gitignored (EAS skips ignored files)', () => {
    const cert = read('certs/certificate.pem')
    expect(cert).toContain('BEGIN CERTIFICATE')
    expect(cert).not.toContain('PRIVATE KEY')
    expect(read('.gitignore')).toContain('!certs/certificate.pem')
  })

  it('pins one scope key for EAS and every hub', () => {
    expect(config).toContain('./plugins/withFixedUpdatesScopeKey')
  })

  it('patches expo-updates so an override never drops the embedded bundle', () => {
    const patch = readdirSync(join(root, 'patches')).find((f) => f.startsWith('expo-updates+'))
    expect(patch).toBeDefined()
    const body = read(`patches/${patch}`)
    expect(body).toContain('-      if (disableAntiBrickingMeasures && configOverride != null) {')
    expect(body).toContain('-    if getDisableAntiBrickingMeasures(fromDictionary: config) && configOverride != nil {')
    expect(existsSync(join(root, 'docs/hub-ota.md'))).toBe(true)
  })

  it('does not bump the runtime in this change (the native release script does)', () => {
    expect(config).toMatch(/runtimeVersion: "\d+\.\d+\.\d+"/)
  })
})
