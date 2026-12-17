import { describe, expect, it } from 'vitest'

import { backTarget, frameBars } from '../shell-frame-model.js'
import { shellPageBars, shellPagesApp, SHELL_OWNER } from '../shell-pages.js'
import { viewerApp, viewerOwnerOf } from '../viewer-app.js'

describe('the shell pages are the shell\'s, not the Viewer\'s (planning#1267)', () => {
  it.each(['/general-settings', '/account'])('%s: no Viewer entry owns it and the Viewer\'s bar rules know nothing of it', (path) => {
    expect(viewerOwnerOf(path)).toBeNull()
    expect(viewerApp.bottomBarHiddenFor ?? []).not.toContain(path)
    expect(frameBars({ pathname: path, nav: viewerApp, active: 'viewer', immersive: false, keyboardOpen: false })).toEqual({ top: 'hidden', bottom: false })
  })

  it.each(['/general-settings', '/account', '/general-settings/'])('%s: the shell owns it, the inner bar and no bottom bar', (path) => {
    expect(shellPagesApp.ownerOf(path)).toBe(SHELL_OWNER)
    expect(shellPageBars(path)).toEqual({ top: 'inner', bottom: false })
  })

  it('the answered call is the shell\'s: inner bar, no bottom bar, Back lands on the app the shell opens (planning#972)', () => {
    expect(viewerOwnerOf('/call/7')).toBeNull()
    expect(shellPagesApp.ownerOf('/call/7')).toBe(SHELL_OWNER)
    expect(shellPageBars('/call/7')).toEqual({ top: 'inner', bottom: false })
    expect(backTarget(shellPagesApp, '/call/7', false)).toEqual({ kind: 'replace', href: '/cameras' })
  })

  it('a cold link has nothing to pop: Back lands on the app the shell opens', () => {
    expect(backTarget(shellPagesApp, '/general-settings', false)).toEqual({ kind: 'replace', href: '/cameras' })
    expect(backTarget(shellPagesApp, '/general-settings', true)).toEqual({ kind: 'pop' })
  })

  it('a route of a child app is not a shell page', () => {
    expect(shellPagesApp.ownerOf('/cameras')).toBeNull()
    expect(shellPagesApp.ownerOf('/settings/cameras')).toBeNull()
  })
})
