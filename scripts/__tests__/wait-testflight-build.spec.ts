import { generateKeyPairSync, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
// @ts-expect-error — a plain .mjs script without type declarations
import { apiToken, buildsUrl, verdictOf } from '../ci/wait-testflight-build.mjs'

const listed = (...states: readonly string[]): unknown => ({ data: states.map((processingState) => ({ attributes: { processingState } })) })

describe('wait-testflight-build (planning#1497)', () => {
  it('accepts only a build Apple has finished processing', () => {
    expect(verdictOf(listed('VALID'))).toBe('accepted')
    expect(verdictOf(listed('PROCESSING'))).toBe('waiting')
  })

  it('a refused build is refused', () => {
    expect(verdictOf(listed('INVALID'))).toBe('refused')
    expect(verdictOf(listed('FAILED'))).toBe('refused')
  })

  it('a build that is not listed is never taken for accepted', () => {
    expect(verdictOf(listed())).toBe('waiting')
    expect(verdictOf({})).toBe('waiting')
  })

  it('asks for this version and this build number only', () => {
    const query = new URL(buildsUrl({ appId: '1', version: '0.1.2', buildNumber: '3' })).searchParams
    expect(query.get('filter[version]')).toBe('3')
    expect(query.get('filter[preReleaseVersion.version]')).toBe('0.1.2')
  })

  it('signs a token the public key verifies', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' })
    const [head, body, signature] = String(apiToken({ keyId: 'k', issuerId: 'i', privateKeyPem, nowSeconds: 100 })).split('.')
    expect(verify('sha256', Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature ?? '', 'base64url'))).toBe(true)
  })
})
