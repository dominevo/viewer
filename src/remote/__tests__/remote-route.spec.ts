import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { remoteRoute } from '../remote-route'

describe('remoteRoute', () => {
  it('names the device and carries an encoded title', () => {
    expect(remoteRoute(12, undefined)).toBe('/remote/12')
    expect(remoteRoute(12, '')).toBe('/remote/12')
    expect(remoteRoute(12, 'Living room TV')).toBe('/remote/12?name=Living%20room%20TV')
  })

  it('the remote sheet has no full-screen button (planning#1130); the hero row still opens the route', () => {
    const sheet = readFileSync(new URL('../../components/camera/remote/RemoteSheet.tsx', import.meta.url), 'utf8')
    expect(sheet).not.toContain('remoteRoute(')
    expect(sheet).not.toContain('remote-open-full')
    expect(sheet).toContain('RemoteKeyPad')
    const hero = readFileSync(new URL('../../hero/HeroRowBody.tsx', import.meta.url), 'utf8')
    expect(hero).toContain('remoteRoute(')
  })
})
