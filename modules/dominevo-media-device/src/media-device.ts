/**
 * The surface an app's own screen gets (planning#1762): the screen's brightness and the audio outputs that appear or go
 * away. The native side keeps every rule; this only hands its functions out one by one.
 */

export type OutputKind = 'wired' | 'bluetooth' | 'other'

export interface OutputChange {
  /** An output appeared (`true`), or the one in use went away. */
  readonly connected: boolean
  readonly kind: OutputKind
}

export interface OutputSubscription {
  readonly remove: () => void
}

export interface NativeMediaDevice {
  getBrightness(): Promise<number>
  setBrightness(value: number): Promise<void>
  restoreBrightness(): Promise<void>
  /** The native observers live only while somebody listens (`OnStartObserving` / `OnStopObserving`). */
  addListener(event: 'onOutputChange', listener: (change: OutputChange) => void): OutputSubscription
}

export interface MediaDeviceApi {
  /** 0..1. */
  readonly getBrightness: () => Promise<number>
  /** Only while the app is active: ignored otherwise. Clamped to 0..1; not a number is refused. */
  readonly setBrightness: (value: number) => Promise<void>
  readonly restoreBrightness: () => Promise<void>
  readonly addOutputListener: (listener: (change: OutputChange) => void) => OutputSubscription
}

/** `null` on a binary without the native part. */
export function createMediaDevice(native: NativeMediaDevice | null): MediaDeviceApi | null {
  if (native === null) return null
  return {
    getBrightness: () => native.getBrightness(),
    setBrightness: (value) => native.setBrightness(value),
    restoreBrightness: () => native.restoreBrightness(),
    addOutputListener: (listener) => {
      let subscription: OutputSubscription | null = native.addListener('onOutputChange', listener)
      return {
        remove: () => {
          subscription?.remove()
          subscription = null
        },
      }
    },
  }
}
