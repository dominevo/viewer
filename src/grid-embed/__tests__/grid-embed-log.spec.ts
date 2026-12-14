/**
 * The grid page's `{type:'log'}` messages reach the shared EmbedLogRouter
 * (planning#1215): the grid host used to drop every one of them, so a tile
 * reconnect never reached the hub's client log.
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { coerceGridHostMessage, parseGridHostMessage } from '../embed-messages.js'
import { createGridEmbedLogRouter } from '../grid-embed-log.js'
import { tileReconnectLog } from '../../../embed/src/embed/tile-reconnect-log.js'

const ROOT = process.cwd()

describe('grid embed log messages', () => {
  const wire = { type: 'log', scope: 'grid-tile', msg: 'tile-reconnect', data: { deviceId: 7, reason: 'stall' } }

  it('are accepted by both host validators', () => {
    expect(coerceGridHostMessage(wire)).toEqual(wire)
    expect(parseGridHostMessage(JSON.stringify(wire))).toEqual(wire)
    expect(coerceGridHostMessage({ type: 'log', scope: 1, msg: 'x' })).toBeNull()
  })

  it('reach the router: a tile reconnect ships at info with its deviceId', () => {
    const info = vi.fn()
    const debug = vi.fn()
    const router = createGridEmbedLogRouter({ info, debug })
    const msg = coerceGridHostMessage(wire)
    if (msg === null || msg.type !== 'log') throw new Error('not a log message')
    router.route(msg)
    expect(info).toHaveBeenCalledWith('embed:grid-tile', 'tile-reconnect', { deviceId: 7, reason: 'stall' })
    expect(debug).not.toHaveBeenCalled()
  })

  it('a stream-debug sample is not shipped as a log line on a wall', () => {
    const info = vi.fn()
    const debug = vi.fn()
    const router = createGridEmbedLogRouter({ info, debug })
    router.route({ scope: 'stream-debug', msg: 'sample', data: { at: 1 } })
    expect(info).not.toHaveBeenCalled()
  })

  it('both hosts route them', () => {
    for (const f of ['GridLiveEmbed.tsx', 'GridLiveEmbed.web.tsx']) {
      const src = readFileSync(join(ROOT, 'src', 'grid-embed', f), 'utf8')
      expect(src, f).toContain("case 'log':")
      expect(src, f).toContain('logRouter.route(msg)')
    }
  })
})

describe('the reconnect line names its trigger', () => {
  it('stall carries the silence length and attempt', () => {
    expect(tileReconnectLog({ reason: 'stall', sinceLastFrameMs: 10_040.4, attempt: 2 }).data).toEqual({
      reason: 'stall',
      sinceLastFrameMs: 10_040,
      attempt: 2,
    })
  })
  it('a player reconnect carries its state, and differs from a stall', () => {
    const player = tileReconnectLog({ reason: 'player', playerState: 'disconnected' })
    expect(player.data).toEqual({ reason: 'player', playerState: 'disconnected' })
    expect(player.data.reason).not.toBe('stall')
  })
  it('the grid tile emits it with the device id on both paths', () => {
    const src = readFileSync(join(ROOT, 'embed', 'src', 'components', 'GridTilePlayer.tsx'), 'utf8')
    expect(src.match(/emitDeviceLog\(line\.scope, line\.msg, deviceId, line\.data\)/g)?.length).toBe(2)
  })
})
