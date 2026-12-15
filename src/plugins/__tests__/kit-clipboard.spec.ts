/**
 * @vitest-environment jsdom
 *
 * `useKitClipboard`: the viewer's `copyText` first (native module / async clipboard API), then, on the web only,
 * a selected textarea for a page where the async API is missing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ctl = vi.hoisted(() => ({ os: 'web' as 'web' | 'ios', copyResult: false, copied: [] as string[] }))

vi.mock('react-native', () => ({ Platform: { get OS() { return ctl.os } } }))
vi.mock('../../lib/copy-text.js', () => ({ copyText: async (t: string) => (ctl.copied.push(t), ctl.copyResult) }))

import { copyToKitClipboard } from '../kit-clipboard.js'

let exec: ReturnType<typeof vi.fn>
beforeEach(() => {
  ctl.os = 'web'
  ctl.copyResult = false
  ctl.copied.length = 0
  exec = vi.fn(() => true)
  Object.defineProperty(document, 'execCommand', { value: exec, configurable: true })
})
afterEach(() => vi.unstubAllGlobals())

describe('copyToKitClipboard', () => {
  it('is true when the viewer copy worked, without the textarea fallback', async () => {
    ctl.copyResult = true
    expect(await copyToKitClipboard('hello')).toBe(true)
    expect(exec).not.toHaveBeenCalled()
  })

  it('falls back to a selected textarea on the web and leaves no element behind', async () => {
    expect(await copyToKitClipboard('hello')).toBe(true)
    expect(exec).toHaveBeenCalledWith('copy')
    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })

  it('is false when the web fallback refuses', async () => {
    exec.mockReturnValue(false)
    expect(await copyToKitClipboard('hello')).toBe(false)
  })

  it('is false on the phone when the native copy failed (no web fallback there)', async () => {
    ctl.os = 'ios'
    expect(await copyToKitClipboard('hello')).toBe(false)
    expect(exec).not.toHaveBeenCalled()
  })
})
