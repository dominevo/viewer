import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))

import { resolveCapabilities } from '../capabilities.js'

const v2Bridge = { prepareHub: () => 1, openAuthSession: () => 1 }
const v3Bridge = {
  ...v2Bridge,
  openAppView: () => 1,
  setAppViewBounds: () => 1,
  closeAppView: () => 1,
  onAppViewState: () => 1,
}

describe('platform capabilities', () => {
  it('a plain browser reports both absent', () => {
    expect(resolveCapabilities('web', null)).toEqual({ appFrame: 'absent', authSession: 'absent' })
  })
  it('the desktop shell reports what its bridge exposes', () => {
    expect(resolveCapabilities('web', v3Bridge)).toEqual({ appFrame: 'present', authSession: 'present' })
  })
  it('an older shell can sign in but cannot frame', () => {
    expect(resolveCapabilities('web', v2Bridge)).toEqual({ appFrame: 'absent', authSession: 'present' })
  })
  it('a shell with only part of the view methods cannot frame', () => {
    expect(resolveCapabilities('web', { ...v2Bridge, openAppView: () => 1 }).appFrame).toBe('absent')
  })
  it('native frames through its WebView and has no shell sign-in window', () => {
    expect(resolveCapabilities('ios', null)).toEqual({ appFrame: 'present', authSession: 'absent' })
  })
})
