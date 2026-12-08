import { describe, expect, it, vi } from 'vitest'

import type { ShellAppViewApi } from '../../auth/desktop-shell.js'
import { boundsFromMeasure, createAppViewSession, createPlacementDriver, phaseForState, refusalMessageKey, type AppViewPhase } from '../desktop-app-view-model.js'

const B1 = { x: 10, y: 20, width: 300, height: 200 }
const B2 = { x: 10, y: 20, width: 400, height: 250 }
const request = { hubOrigin: 'https://hub.example', handoffUrl: 'https://hub.example/api/auth/browser-handoff?c=1', loadAfter: '/app/x', bounds: B1 }
const log = { info: vi.fn() }

function fakeApi(open: unknown = { status: 'open', viewId: 'v1' }) {
  let listener: ((id: unknown, state: unknown) => void) | null = null
  const unsubscribe = vi.fn()
  const api: ShellAppViewApi = {
    openAppView: vi.fn(() => Promise.resolve(open)),
    setAppViewBounds: vi.fn(() => Promise.resolve(null)),
    closeAppView: vi.fn(() => Promise.resolve()),
    onAppViewState: (l) => {
      listener = l
      return unsubscribe
    },
  }
  return { api, emit: (id: unknown, s: unknown) => listener?.(id, s), unsubscribe }
}
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('bounds and state mapping', () => {
  it('rounds to whole pixels and rejects an empty or non-finite rectangle', () => {
    expect(boundsFromMeasure(1.4, 2.6, 100.2, 50.5)).toEqual({ x: 1, y: 3, width: 100, height: 51 })
    expect(boundsFromMeasure(0, 0, 0, 50)).toBeNull()
    expect(boundsFromMeasure(NaN, 0, 10, 10)).toBeNull()
  })
  it('maps every shell state', () => {
    expect(phaseForState('loaded')).toEqual({ phase: 'loaded' })
    expect(phaseForState('failed').phase).toBe('failed')
    expect(phaseForState('closed')).toEqual({ phase: 'failed', messageKey: 'v2.apps.desktopView.closed' })
  })
  it('maps each refusal to a message key', () => {
    expect(refusalMessageKey('origin-not-prepared')).toBe('v2.apps.desktopView.refused.originNotPrepared')
    expect(refusalMessageKey('view-limit')).toBe('v2.apps.desktopView.refused.viewLimit')
    expect(refusalMessageKey('invalid-bounds')).toBe('v2.apps.desktopView.refused.generic')
  })
})

describe('the app view session', () => {
  it('opens with the request, then loading, then loaded from the shell', async () => {
    const { api, emit } = fakeApi()
    const phases: AppViewPhase[] = []
    const s = createAppViewSession(api, (p) => phases.push(p), log)
    s.start(request)
    await flush()
    expect(api.openAppView).toHaveBeenCalledWith(request)
    emit('v1', { kind: 'loaded' })
    expect(phases).toEqual([{ phase: 'loading' }, { phase: 'loaded' }])
  })
  it('a refusal becomes a failure with its message', async () => {
    const { api } = fakeApi({ status: 'refused', reason: 'view-limit' })
    const phases: AppViewPhase[] = []
    createAppViewSession(api, (p) => phases.push(p), log).start(request)
    await flush()
    expect(phases).toEqual([{ phase: 'failed', messageKey: 'v2.apps.desktopView.refused.viewLimit' }])
  })
  it('a state for a different view is ignored', async () => {
    const { api, emit } = fakeApi()
    const phases: AppViewPhase[] = []
    createAppViewSession(api, (p) => phases.push(p), log).start(request)
    await flush()
    emit('other', { kind: 'failed' })
    expect(phases).toEqual([{ phase: 'loading' }])
  })
  it('a state that lands before the open resolves is not lost', async () => {
    const { api, emit } = fakeApi()
    const phases: AppViewPhase[] = []
    createAppViewSession(api, (p) => phases.push(p), log).start(request)
    emit('v1', { kind: 'loaded' })
    await flush()
    expect(phases).toEqual([{ phase: 'loading' }, { phase: 'loaded' }])
  })
  it('sends changed bounds once and skips identical ones', async () => {
    const { api } = fakeApi()
    const s = createAppViewSession(api, () => undefined, log)
    s.start(request)
    await flush()
    s.setBounds(B1)
    s.setBounds(B2)
    s.setBounds(B2)
    expect(api.setAppViewBounds).toHaveBeenCalledTimes(1)
    expect(api.setAppViewBounds).toHaveBeenCalledWith('v1', B2)
  })
  it('unmount closes the view and stops listening', async () => {
    const { api, unsubscribe } = fakeApi()
    const s = createAppViewSession(api, () => undefined, log)
    s.start(request)
    await flush()
    s.dispose()
    expect(api.closeAppView).toHaveBeenCalledWith('v1')
    expect(unsubscribe).toHaveBeenCalled()
  })
  it('unmount while the open is in flight closes the view once it exists', async () => {
    const { api } = fakeApi()
    const s = createAppViewSession(api, () => undefined, log)
    s.start(request)
    s.dispose()
    await flush()
    expect(api.closeAppView).toHaveBeenCalledWith('v1')
  })
  it('prepares the hub first and stops when it is not ready', async () => {
    const { api } = fakeApi()
    const phases: AppViewPhase[] = []
    createAppViewSession({ ...api, prepareHub: vi.fn(() => Promise.resolve({ status: 'declined' })) }, (p) => phases.push(p), log).start(request)
    await flush()
    expect(api.openAppView).not.toHaveBeenCalled()
    expect(phases).toEqual([{ phase: 'failed', messageKey: 'v2.apps.desktopView.refused.originNotPrepared' }])
  })
})

describe('the placement driver', () => {
  const { handoffUrl, hubOrigin, loadAfter } = request
  const req = () => ({ handoffUrl, hubOrigin, loadAfter })
  const fakeSession = () => ({ start: vi.fn(), setBounds: vi.fn(), dispose: vi.fn() })

  it('the first measurement starts the session, later ones move the view', () => {
    const session = fakeSession()
    const driver = createPlacementDriver(() => session, req)
    driver.measured(B1)
    driver.measured(B2)
    expect(session.start).toHaveBeenCalledTimes(1)
    expect(session.setBounds).toHaveBeenCalledWith(B2)
  })
  it('a measurement answering after unmount starts nothing', () => {
    const make = vi.fn(fakeSession)
    const driver = createPlacementDriver(make, req)
    driver.dispose()
    driver.measured(B1)
    expect(make).not.toHaveBeenCalled()
  })
  it('dispose closes a started session', () => {
    const session = fakeSession()
    const driver = createPlacementDriver(() => session, req)
    driver.measured(B1)
    driver.dispose()
    expect(session.dispose).toHaveBeenCalled()
  })
})
