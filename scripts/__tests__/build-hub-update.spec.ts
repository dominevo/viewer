import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain .mjs script, no declaration file
import { buildManifest, describeAsset, signManifest, uuidFromSeed, verifyManifest } from '../build-hub-update.mjs'

const files: Record<string, Buffer> = {
  'bundles/ios.hbc': Buffer.from('bundle-bytes'),
  'assets/a': Buffer.from('png-bytes'),
  'assets/b': Buffer.from('font-bytes'),
}
const readFile = (rel: string): Buffer => {
  const f = files[rel]
  if (!f) throw new Error(`missing ${rel}`)
  return f
}
const platformMetadata = {
  bundle: 'bundles/ios.hbc',
  assets: [
    { path: 'assets/a', ext: 'png' },
    { path: 'assets/b', ext: 'ttf' },
  ],
}
const build = (createdAt = '2026-12-01T10:00:00.000Z') =>
  buildManifest({
    platform: 'ios',
    platformMetadata,
    runtimeVersion: '0.1.11',
    createdAt,
    expoClient: { name: 'Dominevo' },
    readFile,
  })

describe('hub update manifest', () => {
  it('has the Expo Updates v1 shape', () => {
    const { manifest } = build()
    expect(Object.keys(manifest).sort()).toEqual(
      ['assets', 'createdAt', 'extra', 'id', 'launchAsset', 'metadata', 'runtimeVersion'].sort(),
    )
    expect(manifest.runtimeVersion).toBe('0.1.11')
    expect(manifest.extra).toEqual({ expoClient: { name: 'Dominevo' } })
    expect(manifest.launchAsset).toMatchObject({
      contentType: 'application/javascript',
      fileExtension: '.bundle',
    })
    expect(manifest.assets.map((a: { fileExtension: string }) => a.fileExtension)).toEqual(['.png', '.ttf'])
    expect(manifest.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('names every asset by a RELATIVE url, so one signed manifest works on any hub', () => {
    const { manifest, files: keyed } = build()
    for (const a of [manifest.launchAsset, ...manifest.assets]) {
      expect(a.url).toBe(`assets/${a.key}`)
      expect(a.url).not.toMatch(/^[a-z]+:|^\//)
      expect(keyed.has(a.key)).toBe(true)
    }
  })

  it('hashes the bytes: sha256 base64url, key md5 hex', () => {
    const a = describeAsset(Buffer.from('x'), 'png', false)
    expect(a.hash).toBe(crypto.createHash('sha256').update('x').digest('base64url'))
    expect(a.key).toBe(crypto.createHash('md5').update('x').digest('hex'))
  })

  it('is deterministic, and a new createdAt is a new update', () => {
    expect(build().manifest.id).toBe(build().manifest.id)
    expect(build('2026-12-02T10:00:00.000Z').manifest.id).not.toBe(build().manifest.id)
    expect(uuidFromSeed('a')).toBe(uuidFromSeed('a'))
  })

  it('signs the exact manifest bytes; the embedded certificate verifies it, a tampered byte does not', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const bytes = Buffer.from(JSON.stringify(build().manifest))
    const sig = signManifest(bytes, pem)
    expect(verifyManifest(bytes, sig, pub)).toBe(true)
    expect(verifyManifest(Buffer.from(`${bytes.toString()} `), sig, pub)).toBe(false)
  })
})
