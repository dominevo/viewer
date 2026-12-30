import { describe, expect, it } from 'vitest'
import { tokenAllowsTalk } from '../token-talk'

const b64 = (value: unknown): string =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const jwt = (claims: unknown): string => `${b64({ alg: 'HS256' })}.${b64(claims)}.sig`
const share = (talk?: boolean) => ({
  type: 'share-view',
  grant: { kind: 'grid-view', deviceIds: [1], ...(talk === undefined ? {} : { talk }) },
})

describe('tokenAllowsTalk — the talk control follows the token scope', () => {
  it('hides it for a view-only share token (no talk)', () => {
    expect(tokenAllowsTalk(jwt({ scopes: [share()] }))).toBe(false)
    expect(tokenAllowsTalk(jwt({ scopes: [share(false)] }))).toBe(false)
  })
  it('shows it for a share token minted with talk', () => {
    expect(tokenAllowsTalk(jwt({ scopes: [share(true)] }))).toBe(true)
  })
  it('keeps it for credentials that are not a share-view grant', () => {
    expect(tokenAllowsTalk(jwt({ scopes: ['*'] }))).toBe(true)
    expect(tokenAllowsTalk(jwt({ sub: 'x' }))).toBe(true)
  })
  it('keeps it when the token cannot be read (the hub still enforces)', () => {
    expect(tokenAllowsTalk('opaque')).toBe(true)
    expect(tokenAllowsTalk(undefined)).toBe(true)
    expect(tokenAllowsTalk('a.!!!.c')).toBe(true)
  })
  // Rule: a share-view grant RESTRICTS the principal, and the FIRST one decides
  // (the hub's `shareViewGrantOf`, fail closed) — nothing else in the set widens it.
  it('the first share-view grant decides, whatever else the token holds', () => {
    expect(tokenAllowsTalk(jwt({ scopes: ['*', share()] }))).toBe(false)
    expect(tokenAllowsTalk(jwt({ scopes: [share(true), share()] }))).toBe(true)
    expect(tokenAllowsTalk(jwt({ scopes: [share(), share(true)] }))).toBe(false)
  })
  it('follows the token of one notification, which says it by itself', () => {
    const live = (talk?: unknown) => jwt({ kind: 'live-view', deviceId: 7, ...(talk === undefined ? {} : { talk }) })
    expect(tokenAllowsTalk(live(true))).toBe(true)
    expect(tokenAllowsTalk(live(false))).toBe(false)
    expect(tokenAllowsTalk(live())).toBe(false)
    expect(tokenAllowsTalk(live('true'))).toBe(false)
  })
})
