/**
 * frame-media-device — `dominevo-media-device` as ONE app frame holds it (planning#1762). The brightness it set and the
 * outputs it listens to are given back when the frame closes, and while it is not the app on screen. An iPhone drops the
 * level by itself when the app resigns (Control Center, another app): on the way back the open app's last one is put on
 * again.
 */
import type { MediaDeviceApi, OutputChange, OutputSubscription } from '../../modules/dominevo-media-device/src/media-device.js'
import { log } from '../lib/logger.js'

/** React Native's `AppState`, as far as this reads it. */
export interface ForegroundState {
  currentState: string | null | undefined
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void }
}

export interface FrameMediaDevice {
  /** The module the frame's bundle gets in place of `real`. */
  wrap(real: MediaDeviceApi): MediaDeviceApi
  setShown(shown: boolean): void
  close(): void
}

interface Listening {
  readonly listener: (change: OutputChange) => void
  native: OutputSubscription | null
}

export function createFrameMediaDevice(platform: string, app: ForegroundState): FrameMediaDevice {
  let shown = true
  let closed = false
  let device: { readonly real: MediaDeviceApi; readonly api: MediaDeviceApi } | null = null
  /** The level this frame put on the screen and has not given back. */
  let level: number | null = null
  let watching: { remove(): void } | null = null
  const listening = new Set<Listening>()

  const failed = (error: unknown): void => {
    log.warn('plugin', 'the screen brightness could not be changed', { error: error instanceof Error ? error.message : String(error) })
  }
  const away = (): boolean => closed || !shown

  function giveBack(): void {
    if (level === null || device === null) return
    level = null
    void device.real.restoreBrightness().catch(failed)
  }

  function detach(): void {
    for (const entry of listening) {
      entry.native?.remove()
      entry.native = null
    }
  }

  function make(real: MediaDeviceApi): MediaDeviceApi {
    if (platform === 'ios' && !closed) {
      watching = app.addEventListener('change', (state) => {
        if (state === 'active' && !away() && level !== null) void real.setBrightness(level).catch(failed)
      })
    }
    return {
      getBrightness: () => real.getBrightness(),
      setBrightness: async (value) => {
        if (away()) return
        const before = level
        // Before the call: a frame that closes while it runs gives the level back after it. Not active: nothing is set.
        if (app.currentState === 'active') level = value
        try {
          await real.setBrightness(value)
        } catch (error: unknown) {
          level = before
          throw error
        }
      },
      restoreBrightness: async () => {
        if (away()) return
        level = null
        await real.restoreBrightness()
      },
      addOutputListener: (listener) => {
        if (closed) return { remove: () => undefined }
        const entry: Listening = { listener, native: shown ? real.addOutputListener(listener) : null }
        listening.add(entry)
        return {
          remove: () => {
            if (!listening.delete(entry)) return
            entry.native?.remove()
            entry.native = null
          },
        }
      },
    }
  }

  return {
    wrap(real) {
      device ??= { real, api: make(real) }
      return device.api
    },
    setShown(next) {
      if (closed || next === shown) return
      shown = next
      if (!next) {
        giveBack()
        detach()
        return
      }
      if (device === null) return
      for (const entry of listening) entry.native = device.real.addOutputListener(entry.listener)
    },
    close() {
      if (closed) return
      giveBack()
      detach()
      listening.clear()
      watching?.remove()
      closed = true
    },
  }
}
