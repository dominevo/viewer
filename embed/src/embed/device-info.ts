/**
 * device-info — the VIEWING device's facts as they cross the bridge
 * (`setDeviceInfo`). They are not hub data: only the host (the app) can read its
 * own battery and link, so it says them; the embed draws the pill at the anchor
 * the config names (`overlay.deviceInfo`). The clock is the embed's own — it
 * ticks locally in the app's language (`locale`).
 *
 * Pure — no React.
 */
import { z } from 'zod'

export const deviceInfoSchema = z.object({
  /** The app's language, for the clock. */
  locale: z.string().min(1),
  /** 0–100 and whether it is charging, or absent where the platform has none. */
  battery: z.object({ percentage: z.number(), charging: z.boolean() }).nullable().optional(),
  /** The link: its kind and the text the host already composed (`72%`, `5G`,
   *  `LAN`), absent when the platform exposes none. */
  network: z
    .object({
      kind: z.enum(['wifi', 'cellular', 'ethernet', 'other', 'offline']),
      strengthPct: z.number().nullable(),
      label: z.string().nullable(),
    })
    .nullable()
    .optional(),
})
export type DeviceInfo = z.infer<typeof deviceInfoSchema>

/** Below this wifi quality the link reads as weak. Mirrors the app's pill. */
export const WEAK_WIFI_PCT = 35
/** Below this charge the battery reads as low. Mirrors `BatteryBadge`. */
export const LOW_BATTERY_PCT = 20

/** Parse a bridge payload; anything malformed is "no info" (the pill is absent). */
export function parseDeviceInfo(value: unknown): DeviceInfo | undefined {
  const parsed = deviceInfoSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}
