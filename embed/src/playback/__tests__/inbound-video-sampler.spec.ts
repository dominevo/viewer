import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  INBOUND_VIDEO_LOG_MSG,
  inboundVideoLine,
  startInboundVideoSampler,
  type StatsReportLike,
} from '../inbound-video-sampler.js'
import { RecordedTrackSession } from '../recorded-track-session.js'

function report(stats: Record<string, unknown>[]): StatsReportLike {
  return { forEach: (cb) => stats.forEach(cb) }
}

const INBOUND = {
  type: 'inbound-rtp',
  kind: 'video',
  framesReceived: 12,
  framesDecoded: 10,
  keyFramesDecoded: 2,
  framesDropped: 1,
  pliCount: 3,
  decoderImplementation: 'VideoToolbox',
  frameWidth: 1280,
  frameHeight: 720,
  jitter: 0.1,
}

afterEach(() => {
  vi.useRealTimers()
})

describe('inboundVideoLine', () => {
  it('keeps only the compact fields of the inbound video stat', () => {
    expect(inboundVideoLine(report([{ type: 'inbound-rtp', kind: 'audio' }, INBOUND]))).toEqual({
      framesReceived: 12,
      framesDecoded: 10,
      keyFramesDecoded: 2,
      framesDropped: 1,
      pliCount: 3,
      decoderImplementation: 'VideoToolbox',
      frameWidth: 1280,
      frameHeight: 720,
    })
  })

  it('is null when the report has no inbound video', () => {
    expect(inboundVideoLine(report([{ type: 'transport' }]))).toBeNull()
  })
})

describe('startInboundVideoSampler', () => {
  it('logs once per interval and stops for good when stopped', async () => {
    vi.useFakeTimers()
    const log = vi.fn()
    const getStats = vi.fn(async () => report([INBOUND]))
    const stop = startInboundVideoSampler({ getStats, log })
    await vi.advanceTimersByTimeAsync(3000)
    expect(log).toHaveBeenCalledTimes(3)
    expect(log).toHaveBeenCalledWith(INBOUND_VIDEO_LOG_MSG, expect.objectContaining({ framesDecoded: 10 }))
    stop()
    stop()
    await vi.advanceTimersByTimeAsync(3000)
    expect(log).toHaveBeenCalledTimes(3)
  })

  it('survives a failing getStats and a null report', async () => {
    vi.useFakeTimers()
    const log = vi.fn()
    const getStats = vi
      .fn<() => Promise<StatsReportLike | null>>()
      .mockRejectedValueOnce(new Error('closed'))
      .mockResolvedValueOnce(null)
      .mockResolvedValue(report([INBOUND]))
    const stop = startInboundVideoSampler({ getStats, log })
    await vi.advanceTimersByTimeAsync(3000)
    stop()
    expect(log).toHaveBeenCalledTimes(1)
  })
})

describe('RecordedTrackSession probe lifecycle', () => {
  function channel() {
    const messageListeners = new Set<(ev: { data: unknown }) => void>()
    return {
      readyState: 'open',
      send: vi.fn(),
      addEventListener: (type: string, cb: (ev: { data: unknown }) => void) => {
        if (type === 'message') messageListeners.add(cb)
      },
      emit: (data: string) => messageListeners.forEach((cb) => cb({ data })),
      removeEventListener: (_t: string, cb: (ev: { data: unknown }) => void) => {
        messageListeners.delete(cb)
      },
    }
  }

  it('samples only after a scrub begins, logs each ack, and stops on dispose', async () => {
    vi.useFakeTimers()
    const logs: string[] = []
    const acks: Record<string, unknown>[] = []
    const getStats = vi.fn(async () => report([INBOUND]))
    const ch = channel()
    const session = new RecordedTrackSession({
      channel: ch,
      video: () => null,
      getStats,
      onLog: (msg, data) => {
        logs.push(msg)
        if (msg === 'scrub:ack-sent') acks.push(data)
      },
    })
    await vi.advanceTimersByTimeAsync(2000)
    expect(getStats).not.toHaveBeenCalled()
    session.begin('d1')
    ch.emit(JSON.stringify({ t: 'position', epochMs: 5000, seq: 7 }))
    expect(acks).toEqual([{ seq: 7, epoch: 5000, droppedSinceLast: 0 }])
    for (let i = 8; i < 12; i++) ch.emit(JSON.stringify({ t: 'position', epochMs: 5000 + i, seq: i }))
    expect(acks).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(300)
    ch.emit(JSON.stringify({ t: 'position', epochMs: 6000, seq: 12 }))
    expect(acks[1]).toEqual({ seq: 12, epoch: 6000, droppedSinceLast: 4 })
    await vi.advanceTimersByTimeAsync(2000)
    expect(logs.filter((m) => m === INBOUND_VIDEO_LOG_MSG)).toHaveLength(2)
    session.dispose()
    await vi.advanceTimersByTimeAsync(3000)
    expect(logs.filter((m) => m === INBOUND_VIDEO_LOG_MSG)).toHaveLength(2)
  })

  it('logs no ack line when the probe is not armed', () => {
    const logs: string[] = []
    const ch = channel()
    const session = new RecordedTrackSession({
      channel: ch,
      video: () => null,
      onLog: (msg) => logs.push(msg),
    })
    session.begin('d1')
    ch.emit(JSON.stringify({ t: 'position', epochMs: 5000, seq: 1 }))
    expect(logs).not.toContain('scrub:ack-sent')
  })
})
