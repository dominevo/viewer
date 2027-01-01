/**
 * The numbers of one player on one device, for the comparison of the native live picture with the page player: the
 * time to the first picture, the delay of the bridge, and the memory of the app's process. No address, camera or
 * ticket is part of them, so the line can be copied anywhere.
 */
export type MeasuredPlayer = 'native' | 'page'

export interface PlayerNumbers {
  readonly player: MeasuredPlayer
  readonly firstPictureMs: number | null
  readonly bridgeMedianMs: number | null
  readonly bridgeWorstMs: number | null
  readonly bridgeSamples: number
  readonly memoryBeforeMb: number | null
  readonly memoryPeakMb: number | null
}

export interface PlayerMeasure {
  firstPicture(nowMs: number): void
  bridge(sentAtMs: number, nowMs: number): void
  memory(megabytes: number): void
  numbers(): PlayerNumbers
}

/** The newest delays kept: enough for a minute of events, and bounded. */
const BRIDGE_SAMPLES_MAX = 2000
const WORST_SHARE = 0.95

export function measurePlayer(player: MeasuredPlayer, startedAtMs: number): PlayerMeasure {
  let firstPictureMs: number | null = null
  let delays: readonly number[] = []
  let memoryBeforeMb: number | null = null
  let memoryPeakMb: number | null = null
  return {
    firstPicture(nowMs) {
      firstPictureMs ??= nowMs - startedAtMs
    },
    bridge(sentAtMs, nowMs) {
      const delay = nowMs - sentAtMs
      if (!Number.isFinite(delay)) return
      // Two clocks of one device: a delay below zero is a rounding.
      delays = [...delays, Math.max(0, delay)].slice(-BRIDGE_SAMPLES_MAX)
    },
    memory(megabytes) {
      if (!Number.isFinite(megabytes)) return
      memoryBeforeMb ??= megabytes
      memoryPeakMb = Math.max(memoryPeakMb ?? megabytes, megabytes)
    },
    numbers() {
      const sorted = [...delays].sort((a, b) => a - b)
      const at = (share: number): number | null => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? null
      return {
        player, firstPictureMs, bridgeSamples: sorted.length, memoryBeforeMb, memoryPeakMb,
        bridgeMedianMs: sorted[Math.floor(sorted.length / 2)] ?? null,
        bridgeWorstMs: at(WORST_SHARE),
      }
    },
  }
}

const megabytes = (value: number): string => value.toFixed(1)

/** One line for both players: `first` to the first picture, `bridge` usual/worst (count), `memory` before>most. */
export function comparisonLine(players: readonly PlayerNumbers[]): string {
  const said = players.map((numbers) => {
    const first = numbers.firstPictureMs === null ? 'none' : `${Math.round(numbers.firstPictureMs)}ms`
    const bridge =
      numbers.bridgeMedianMs === null || numbers.bridgeWorstMs === null
        ? 'none'
        : `${Math.round(numbers.bridgeMedianMs)}/${Math.round(numbers.bridgeWorstMs)}ms(${numbers.bridgeSamples})`
    const memory =
      numbers.memoryBeforeMb === null || numbers.memoryPeakMb === null
        ? 'none'
        : `${megabytes(numbers.memoryBeforeMb)}>${megabytes(numbers.memoryPeakMb)}MB`
    return `${numbers.player} first=${first} bridge=${bridge} memory=${memory}`
  })
  return ['live-picture compare', ...said].join(' | ')
}
