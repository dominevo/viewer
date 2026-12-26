import { describe, it, expect, vi } from 'vitest'
import {
  bootBody,
  createLiveTimingReporter,
  failureReason,
  reporterFor,
  timedBridge,
  LiveTimingBody,
  selectedPair,
  timeOffer,
  watchFirstFrame,
  watchPeer,
  type WatchedPeer,
  type WatchedVideo,
} from '../live-timing'
import { LIVE_TIMING_HANDLER, postLiveTiming } from '../host-bridge'

function recorder(): { bodies: LiveTimingBody[]; reporter: ReturnType<typeof createLiveTimingReporter>; tick: (n: number) => void } {
  const bodies: LiveTimingBody[] = []
  let clock = 1000
  const reporter = createLiveTimingReporter({
    deviceId: 7,
    now: () => clock,
    post: (b) => {
      bodies.push(b)
      return true
    },
  })
  return { bodies, reporter, tick: (n) => void (clock += n) }
}

describe('reporter', () => {
  it('reports the first offer as a step and every later one as a retry with its attempt', () => {
    const { bodies, reporter } = recorder()
    reporter.offerSent({ target: 'auto-low' })
    reporter.offerSent({ target: 'auto-low' })
    reporter.offerSent({ target: 'auto-adaptive' })
    expect(bodies.map((b) => b.step)).toEqual(['offer-sent', 'retry', 'retry'])
    expect(bodies[2]?.detail).toEqual({ target: 'auto-adaptive', attempt: 3 })
    expect(bodies[0]?.deviceId).toBe(7)
  })

  it('reports answer, ICE and first frame once, and every failure', () => {
    const { bodies, reporter } = recorder()
    reporter.answerReceived(120.4)
    reporter.answerReceived(50)
    reporter.iceConnected({ pair: 'relay' })
    reporter.iceConnected({ pair: 'host' })
    reporter.dtlsConnected()
    reporter.dtlsConnected()
    reporter.firstFrame({ width: 640, height: 360 })
    reporter.firstFrame({ width: 1, height: 1 })
    reporter.failure('ice', { state: 'failed' })
    reporter.failure('ice', { state: 'failed' })
    expect(bodies.map((b) => b.step)).toEqual([
      'answer-received',
      'ice-connected',
      'dtls-connected',
      'first-frame',
      'failure',
      'failure',
    ])
    expect(bodies[0]?.detail).toEqual({ ms: 120 })
    expect(bodies[4]?.detail).toEqual({ state: 'failed', step: 'ice' })
  })
})

describe('timeOffer', () => {
  it('marks both ends and passes the result and the arguments through', async () => {
    const { bodies, reporter } = recorder()
    const offer = vi.fn(async (a: string, b: number) => `${a}${b}`)
    const timed = timeOffer(offer, reporter, () => 1000, () => ({ target: 'auto-low' }))
    await expect(timed('x', 2)).resolves.toBe('x2')
    expect(offer).toHaveBeenCalledWith('x', 2)
    expect(bodies.map((b) => b.step)).toEqual(['offer-sent', 'answer-received'])
  })

  it('reports a rejection as an offer failure and rethrows it', async () => {
    const { bodies, reporter } = recorder()
    const boom = new Error('https://hub.example.com/x refused')
    const timed = timeOffer(async () => Promise.reject(boom), reporter, () => 1000, () => ({}))
    await expect(timed()).rejects.toBe(boom)
    const failure = bodies.find((b) => b.step === 'failure')
    expect(failure?.detail.step).toBe('offer')
    expect(JSON.stringify(failure)).not.toContain('hub.example.com')
  })
})

describe('failureReason', () => {
  it('keeps a known error name and never any of the message', () => {
    expect(failureReason(new TypeError('network down https://a.b/c'))).toBe('TypeError')
    expect(failureReason(new Error('10.0.0.5 unreachable'))).toBe('Error')
    expect(failureReason(new Error('hub.local refused'))).not.toContain('hub')
    const odd = new Error('x')
    odd.name = 'host-10.0.0.5'
    expect(failureReason(odd)).toBe('Error')
    expect(failureReason('x')).toBe('string')
  })
})

describe('selectedPair', () => {
  const report = (entries: object[]) => ({ forEach: (cb: (e: object) => void) => entries.forEach(cb) })
  const entries = (localType: string, remoteType: string): object[] => [
    { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
    { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R' },
    { id: 'L', type: 'local-candidate', candidateType: localType, protocol: 'udp' },
    { id: 'R', type: 'remote-candidate', candidateType: remoteType },
  ]

  it('is relay when either end is relayed, srflx for a reflexive end, else host', () => {
    expect(selectedPair(report(entries('host', 'relay'))).pair).toBe('relay')
    expect(selectedPair(report(entries('srflx', 'host'))).pair).toBe('srflx')
    expect(selectedPair(report(entries('host', 'host')))).toEqual({
      pair: 'host',
      localType: 'host',
      remoteType: 'host',
      protocol: 'udp',
    })
  })

  it('falls back to the nominated succeeded pair, and says unknown when nothing is selected', () => {
    const fallback = entries('relay', 'host').filter((e) => (e as { type: string }).type !== 'transport')
    ;(fallback[0] as Record<string, unknown>).nominated = true
    ;(fallback[0] as Record<string, unknown>).state = 'succeeded'
    expect(selectedPair(report(fallback)).pair).toBe('relay')
    expect(selectedPair(report([])).pair).toBe('unknown')
  })
})

describe('watchPeer', () => {
  function fakePeer(
    state: string,
    entries: object[] = [],
    connection = 'new',
  ): WatchedPeer & { fire: (s: string) => void; fireConnection: (s: string) => void } {
    const listeners: Record<string, () => void> = {}
    const peer = {
      iceConnectionState: state,
      connectionState: connection,
      addEventListener: (t: string, l: () => void) => void (listeners[t] = l),
      removeEventListener: (t: string) => void delete listeners[t],
      getStats: async () => ({ forEach: (cb: (e: never) => void) => entries.forEach((e) => cb(e as never)) }),
      fire(s: string) {
        ;(peer as { iceConnectionState: string }).iceConnectionState = s
        listeners.iceconnectionstatechange?.()
      },
      fireConnection(s: string) {
        ;(peer as { connectionState: string }).connectionState = s
        listeners.connectionstatechange?.()
      },
    }
    return peer
  }

  it('reports dtls-connected once, only when connectionState is connected', () => {
    const { bodies, reporter } = recorder()
    const peer = fakePeer('connected', [], 'connecting')
    watchPeer(peer, reporter)
    expect(bodies.some((b) => b.step === 'dtls-connected')).toBe(false)
    peer.fireConnection('connected')
    peer.fireConnection('connected')
    expect(bodies.filter((b) => b.step === 'dtls-connected')).toHaveLength(1)
  })

  it('reports dtls-connected at once when the peer is already connected', () => {
    const { bodies, reporter } = recorder()
    watchPeer(fakePeer('new', [], 'connected'), reporter)
    expect(bodies.map((b) => b.step)).toEqual(['dtls-connected'])
  })

  it('reports a dtls failure, unless ICE already failed', () => {
    const first = recorder()
    const peer = fakePeer('checking')
    watchPeer(peer, first.reporter)
    peer.fireConnection('failed')
    expect(first.bodies.at(-1)).toMatchObject({ step: 'failure', detail: { step: 'dtls', state: 'failed' } })

    const second = recorder()
    const iceDown = fakePeer('checking')
    watchPeer(iceDown, second.reporter)
    iceDown.fire('failed')
    iceDown.fireConnection('failed')
    expect(second.bodies.filter((b) => b.step === 'failure')).toHaveLength(1)
  })

  it('reports ICE connected with the selected pair, and a failure when it goes down', async () => {
    const { bodies, reporter } = recorder()
    const peer = fakePeer('checking', [
      { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
      { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R' },
      { id: 'L', type: 'local-candidate', candidateType: 'relay', protocol: 'udp' },
      { id: 'R', type: 'remote-candidate', candidateType: 'host' },
    ])
    watchPeer(peer, reporter)
    peer.fire('connected')
    await vi.waitFor(() => expect(bodies.some((b) => b.step === 'ice-connected')).toBe(true))
    expect(bodies.find((b) => b.step === 'ice-connected')?.detail.pair).toBe('relay')
    const before = bodies.length
    peer.fire('disconnected')
    expect(bodies).toHaveLength(before)
    peer.fire('failed')
    expect(bodies.at(-1)?.detail).toEqual({ state: 'failed', step: 'ice' })
  })

  it('watches a peer once however often it is handed in', () => {
    const { reporter } = recorder()
    const peer = fakePeer('new')
    const add = vi.spyOn(peer, 'addEventListener')
    watchPeer(peer, reporter)
    watchPeer(peer, reporter)
    expect(add).toHaveBeenCalledTimes(2)
  })
})

describe('watchFirstFrame', () => {
  it('reports the presented frame with the received resolution', () => {
    const { bodies, reporter } = recorder()
    let present: () => void = () => undefined
    const video: WatchedVideo = {
      videoWidth: 640,
      videoHeight: 360,
      requestVideoFrameCallback: (cb) => {
        present = cb
        return 1
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }
    watchFirstFrame(video, reporter)
    expect(bodies).toHaveLength(0)
    present()
    expect(bodies[0]).toMatchObject({ step: 'first-frame', detail: { width: 640, height: 360 } })
  })

  it('falls back to playing once the video has a size', () => {
    const { bodies, reporter } = recorder()
    const listeners: Record<string, () => void> = {}
    const video = {
      videoWidth: 0,
      videoHeight: 0,
      addEventListener: (t: string, l: () => void) => void (listeners[t] = l),
      removeEventListener: (t: string) => void delete listeners[t],
    } as unknown as WatchedVideo
    watchFirstFrame(video, reporter)
    listeners.playing?.()
    expect(bodies).toHaveLength(0)
    ;(video as { videoWidth: number }).videoWidth = 320
    listeners.playing?.()
    expect(bodies).toHaveLength(1)
  })
})

describe('tile wiring', () => {
  const deps = { deviceId: 3, now: () => 1, post: () => true }
  const bridge = { handleOffer: async () => ({ sessionId: 's', sdpAnswer: 'a' }), reoffer: async () => ({ sessionId: 's', sdpAnswer: 'a' }) }

  it('has no reporter outside the notification extension, and then the bridge is the same object', () => {
    const reporter = reporterFor(false, deps)
    expect(reporter).toBeNull()
    expect(timedBridge(bridge, reporter, () => 1, () => ({}))).toBe(bridge)
  })

  it('times both calls of the bridge inside the extension', async () => {
    const bodies: LiveTimingBody[] = []
    const reporter = reporterFor(true, { ...deps, post: (b) => (bodies.push(b), true) })
    expect(reporter).not.toBeNull()
    const timed = timedBridge(bridge, reporter, () => 1, () => ({ target: 'auto-low' }))
    expect(timed).not.toBe(bridge)
    await timed.handleOffer('sdp')
    expect(bodies.map((b) => b.step)).toEqual(['offer-sent', 'answer-received'])
  })
})

describe('boot and the handler', () => {
  it('stamps the boot mark with the page time', () => {
    expect(bootBody(5000, 812.6)).toEqual({ step: 'embed-boot', at: 5000, detail: { pageMs: 813 } })
  })

  it('posts only inside the extension', () => {
    expect(postLiveTiming({ step: 'x' })).toBe(false)
    const post = vi.fn()
    Reflect.set(window, 'webkit', { messageHandlers: { [LIVE_TIMING_HANDLER]: { postMessage: post } } })
    expect(postLiveTiming({ step: 'x' })).toBe(true)
    expect(post).toHaveBeenCalledWith({ step: 'x' })
    Reflect.deleteProperty(window, 'webkit')
  })
})
