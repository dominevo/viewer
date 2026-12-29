/**
 * overlay-bridge — what the app says to the single-camera embed about the
 * indicators over its picture. The app says WHAT (`TileOverlayEmbedConfig`),
 * WHERE its own chrome already is (reserved slots), whether its auto-hiding
 * controls show, and the facts of the device it runs on; the page draws, and
 * reads every other value from the hub itself. Mirrors the page's
 * `embed/overlay-contract`.
 *
 * Pure — no React, no native module.
 */
import type { TileOverlayEmbedConfig } from '../grid-embed/embed-config.js'
import type { OverlayAnchor } from '../lib/overlay-position.js'
import type { HostBatteryStatus } from '../data/use-host-battery.js'
import { networkLabel, type HostNetworkStatus } from '../data/host-network.js'

/** Pixels of one anchor's corner the app's native chrome occupies. */
export interface ReservedSlotEmbed {
  readonly width: number
  readonly height: number
}

/** Per anchor; an absent anchor reserves nothing. */
export type ReservedSlotsEmbed = Readonly<Partial<Record<OverlayAnchor, ReservedSlotEmbed>>>

/** Safe-area padding in px; the page's `Insets`. */
export interface InsetsEmbed {
  readonly top: number
  readonly left: number
  readonly right: number
  readonly bottom: number
}

/** The viewing device, as the page's `deviceInfoSchema` reads it. */
export interface DeviceInfoEmbed {
  readonly locale: string
  readonly battery: HostBatteryStatus | null
  readonly network: {
    readonly kind: HostNetworkStatus['kind']
    readonly strengthPct: number | null
    readonly label: string | null
  } | null
}

export function deviceInfoEmbedFor(
  locale: string,
  battery: HostBatteryStatus | null,
  network: HostNetworkStatus | null,
): DeviceInfoEmbed {
  return {
    locale,
    battery,
    network:
      network === null
        ? null
        : { kind: network.kind, strengthPct: network.strengthPct, label: networkLabel(network) },
  }
}

/** What the app pushes about the overlay, as one value so a host
 *  (native WebView, web iframe) has ONE list to forward. */
export interface OverlayBridge {
  readonly overlay: TileOverlayEmbedConfig | null
  readonly reservedSlots: ReservedSlotsEmbed
  /** The auto-hiding controls are showing. */
  readonly controlsVisible: boolean
  /** The picture is zoomed in: the page draws nothing over it, whatever `overlay` places. */
  readonly pictureOnly: boolean
  /** The safe area the app's own chrome keeps clear (notch, home bar, a side
   *  timeline): the page adds it to its stack gutter, as the app's stack did. */
  readonly insets: InsetsEmbed
  /** The LIVE stream is held (paused): the live indicators step aside. */
  readonly livePaused: boolean
  readonly deviceInfo: DeviceInfoEmbed | null
}

/** True when two reserved-slot maps say the same pixels — the app re-sends on a
 *  layout CHANGE only, never per frame. */
export function sameReservedSlots(a: ReservedSlotsEmbed, b: ReservedSlotsEmbed): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    const x = a[key as OverlayAnchor]
    const y = b[key as OverlayAnchor]
    if ((x?.width ?? 0) !== (y?.width ?? 0) || (x?.height ?? 0) !== (y?.height ?? 0)) return false
  }
  return true
}

/** The page's global the app calls; one place for its name. */
export function embedCallScript(method: string, value: unknown): string {
  return `window.__dominevoEmbed && window.__dominevoEmbed.${method} && window.__dominevoEmbed.${method}(${JSON.stringify(value ?? null)}); true;`
}
