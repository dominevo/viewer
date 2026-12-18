import { describe, it, expect } from 'vitest'
import { playbackCommandToMessage, playbackCommandToScript } from '../live-control-map.js'
import { stepDeviceFields } from '../../lib/step-trace.js'

describe('a jog seek carries its press id to the page, as stepFrame does', () => {
  it('on the injected-script transport (native)', () => {
    expect(playbackCommandToScript({ kind: 'seek', epochMs: 5000, stepId: 's1-4' })).toContain(
      'window.__dominevoEmbed.seek(5000,"s1-4")',
    )
    expect(playbackCommandToScript({ kind: 'seek', epochMs: 5000 })).toContain('window.__dominevoEmbed.seek(5000)')
  })

  it('on the postMessage transport (web)', () => {
    expect(playbackCommandToMessage({ kind: 'seek', epochMs: 5000, stepId: 's1-4' })).toEqual({
      kind: 'seek',
      value: 5000,
      stepId: 's1-4',
    })
    expect(playbackCommandToMessage({ kind: 'seek', epochMs: 5000 })).not.toHaveProperty('stepId')
  })
})

describe('a step line names its camera where the hub reads it', () => {
  it('puts deviceId at the top of the entry data (lifted into tags.deviceId by the ingest) and in tags', () => {
    expect(stepDeviceFields(42)).toEqual({ deviceId: 42, tags: { deviceId: 42 } })
    expect(stepDeviceFields(null)).toEqual({})
  })
})
