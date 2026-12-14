import { describe, it, expect } from 'vitest'
import {
  decideForeground,
  needsReconnectAfterPipExit,
  PIP_EXIT_SCRIPT,
  decideExitRequest,
  pipReturnPlan,
  shouldLogRootTouch,
  withinPipReturnWindow,
  PIP_RETURN_PROBE_WINDOW_MS,
  PIP_RETURN_STRATEGY,
} from '../pip-foreground.js'

describe('foreground return while the video may be in PiP', () => {
  it('does nothing when the app was not backgrounded', () => {
    expect(decideForeground({ backgrounded: false, lastPipMode: 'picture-in-picture' })).toBe('none')
  })

  it('never rebuilds the peer while the page is presenting PiP', () => {
    expect(decideForeground({ backgrounded: true, lastPipMode: 'picture-in-picture' })).toBe(
      'exit-pip-then-reconnect',
    )
  })

  it('rebuilds at once when PiP is not up', () => {
    expect(decideForeground({ backgrounded: true, lastPipMode: null })).toBe('reconnect')
    expect(decideForeground({ backgrounded: true, lastPipMode: 'inline' })).toBe('reconnect')
  })

  it('skips the rebuild after PiP exit when the stream kept playing', () => {
    expect(needsReconnectAfterPipExit('playing')).toBe(false)
    expect(needsReconnectAfterPipExit('error')).toBe(true)
    expect(needsReconnectAfterPipExit('connecting')).toBe(true)
  })

  it('the exit script only leaves PiP through the guarded WebKit call', () => {
    expect(PIP_EXIT_SCRIPT).toContain("webkitSetPresentationMode('inline')")
    expect(PIP_EXIT_SCRIPT).toContain("webkitPresentationMode==='picture-in-picture'")
  })
})

describe('#1214 deferred exit and probes', () => {
  it('requests the exit only while the page still presents PiP', () => {
    expect(decideExitRequest('picture-in-picture')).toBe('request')
    expect(decideExitRequest('inline')).toBe('skip')
    expect(decideExitRequest(null)).toBe('skip')
  })
  it('the live strategy is the deferred exit; leave-in-pip asks for nothing', () => {
    expect(PIP_RETURN_STRATEGY).toBe('deferred-exit')
    expect(pipReturnPlan('deferred-exit')).toEqual({ requestExit: true, armFallback: true })
    expect(pipReturnPlan('leave-in-pip')).toEqual({ requestExit: false, armFallback: false })
  })
  it('the exit script reports back', () => {
    expect(PIP_EXIT_SCRIPT).toContain("type:'pipexit'")
  })
  it('root touch: first after foreground, then at most 1/s', () => {
    expect(shouldLogRootTouch({ firstSinceActive: true, nowMs: 10, lastLoggedMs: 9 })).toBe(true)
    expect(shouldLogRootTouch({ firstSinceActive: false, nowMs: 500, lastLoggedMs: 0 })).toBe(false)
    expect(shouldLogRootTouch({ firstSinceActive: false, nowMs: 1000, lastLoggedMs: 0 })).toBe(true)
  })
  it('gesture probe window is 30 s after a PiP return', () => {
    expect(withinPipReturnWindow(5, null)).toBe(false)
    expect(withinPipReturnWindow(PIP_RETURN_PROBE_WINDOW_MS, 0)).toBe(true)
    expect(withinPipReturnWindow(PIP_RETURN_PROBE_WINDOW_MS + 1, 0)).toBe(false)
  })
})
