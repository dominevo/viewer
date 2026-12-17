import { describe, expect, it } from 'vitest'
import { bringUpWatchLink, type WatchLinkKit } from '../watch-link-bootstrap.js'

function setup(isAvailable = true) {
  const calls: string[] = []
  let listener: (body: unknown) => void = () => {}
  const kit: WatchLinkKit = {
    isWatchProbeAvailable: isAvailable,
    subscribeWatchProbeResults: (l) => {
      calls.push('subscribe')
      listener = l
      return () => void calls.push('unsubscribe')
    },
    activateWatchProbe: async () => {
      calls.push('activate')
      return { installed: true }
    },
  }
  const sink = {
    pushEvent: () => void calls.push('event'),
    receive: (body: unknown) => void calls.push(`receive:${JSON.stringify(body)}`),
  }
  return { calls, kit, sink, emit: (body: unknown) => listener(body) }
}

describe('bringUpWatchLink', () => {
  it('subscribes, then activates, then reports the link state', async () => {
    const s = setup()
    await bringUpWatchLink(s.kit, s.sink, () => false)
    expect(s.calls).toEqual(['subscribe', 'activate', 'receive:{"kind":"watch-state","installed":true}'])
  })

  it('routes what the watch sends: a pairing event to the events, anything else to the pairer', async () => {
    const s = setup()
    await bringUpWatchLink(s.kit, s.sink, () => false)
    s.emit({ kind: 'watch-pair-state', paired: false })
    expect(s.calls.at(-1)).toBe('receive:{"kind":"watch-pair-state","paired":false}')
  })

  it('does nothing without the native kit, and lets go when cancelled mid-activation', async () => {
    const off = setup(false)
    expect(await bringUpWatchLink(off.kit, off.sink, () => false)).toBeNull()
    expect(off.calls).toEqual([])
    const s = setup()
    expect(await bringUpWatchLink(s.kit, s.sink, () => true)).toBeNull()
    expect(s.calls).toEqual([])
    let cancelled = false
    const late = setup()
    const activate = late.kit.activateWatchProbe
    const kit: WatchLinkKit = {
      ...late.kit,
      activateWatchProbe: async () => {
        cancelled = true
        return activate()
      },
    }
    expect(await bringUpWatchLink(kit, late.sink, () => cancelled)).toBeNull()
    expect(late.calls).toEqual(['subscribe', 'activate', 'unsubscribe'])
  })
})
