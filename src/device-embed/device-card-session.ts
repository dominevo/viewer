/**
 * The one device-card document, kept by {@link DeviceCardSheetHost} after the
 * detail route has gone. Opening the route presents it; leaving the route
 * parks it. A hidden document is dropped by its owner (a time bound, a memory
 * warning, or the devices panel taking the card).
 */
import type { DeviceConfirmWord } from './device-confirm.js'
import { resetDeviceEmbedClock } from './device-embed-timing.js'

export interface DeviceCardPresent {
  readonly deviceId: number
  readonly deviceName: string
  readonly deviceType: string
}

export interface DeviceCardSession extends DeviceCardPresent {
  readonly phase: 'open' | 'parked'
  /** A prompt a link armed; read once by {@link takeDeviceCardConfirm}. */
  readonly confirm: DeviceConfirmWord | null
}

let session: DeviceCardSession | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function deviceCardSession(): DeviceCardSession | null {
  return session
}

export function subscribeDeviceCardSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function presentDeviceCard(input: DeviceCardPresent): void {
  session = {
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    deviceType: input.deviceType,
    // Presenting the same device again (its name or type changed) keeps a prompt nobody took yet.
    confirm: session?.deviceId === input.deviceId ? session.confirm : null,
    phase: 'open',
  }
  emit()
}

/** The route left. The document stays; the next tap starts a new clock. */
export function parkDeviceCard(): void {
  if (session === null || session.phase === 'parked') return
  session = {
    deviceId: session.deviceId,
    deviceName: session.deviceName,
    deviceType: session.deviceType,
    confirm: session.confirm,
    phase: 'parked',
  }
  resetDeviceEmbedClock()
  emit()
}

export function dropDeviceCard(): void {
  if (session === null) return
  session = null
  emit()
}

/** Drop a parked document so another surface can be the one card. An open sheet is left alone. */
export function dropParkedDeviceCard(): void {
  if (session?.phase !== 'parked') return
  session = null
  emit()
}

/**
 * A link armed a prompt for `deviceId`: one per link, so a second link to the route already mounted arms again. Only the card
 * the session holds can be armed; any other device's link is ignored.
 */
export function armDeviceCardConfirm(deviceId: number, word: DeviceConfirmWord): void {
  if (session === null || session.deviceId !== deviceId) return
  session = { ...session, confirm: word }
  emit()
}

/** The prompt armed for `deviceId`, if any, without taking it (what a view subscribes to). */
export function peekDeviceCardConfirm(deviceId: number): DeviceConfirmWord | null {
  return session !== null && session.deviceId === deviceId ? session.confirm : null
}

/**
 * The prompt armed for `deviceId`, handed out ONCE: a re-render, a park and a return find nothing. The session keeps no copy
 * afterwards, so the prompt can never open a second time.
 */
export function takeDeviceCardConfirm(deviceId: number): DeviceConfirmWord | null {
  if (session === null || session.deviceId !== deviceId || session.confirm === null) return null
  const word = session.confirm
  session = { ...session, confirm: null }
  return word
}
