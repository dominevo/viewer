/**
 * useDeviceLiveFields — the live, readonly values a device publishes, flattened
 * into pickable rows.
 *
 * This is the catalogue behind the overlay's readouts. The operator wanted to
 * pin "the current dB/RMS and similar — sensors linked to the camera, with
 * label and unit exactly as on the UI". TWO server surfaces hold such values,
 * and the catalogue merges both:
 *
 *  1. `deviceManager.getDeviceLiveInfoAggregate` — addon-contributed live
 *     config-UI sections (a camera's pipeline status, for example). Verified
 *     against the live hub on 2026-08-01: for SENSOR devices this returns
 *     `null` — a thermometer's reading is NOT here.
 *  2. The sensor caps' auto-injected `getStatus({ deviceId })` slices —
 *     `temperatureSensor.getStatus` → `{ celsius, unit?, precision? }`, and so
 *     on. This is the SAME source the accessory rows render (see
 *     `use-accessory-controls.ts` `useSensorValue`), so a pinned chip carries
 *     the unit and precision the operator already reads there. Which caps a
 *     device holds comes from `deviceManager.getBindings` (access: view).
 *
 * ## Narrowing
 *
 * The aggregate's `fields` are `z.any()` at the cap boundary (the polymorphic
 * union would be ~14 variants with recursive groups), so the shape is not typed
 * end to end and this module has to do the narrowing itself. Rows that do not
 * carry a key and a scalar value are DROPPED — a group, a button, an editor
 * widget is not something to draw over a picture.
 *
 * ## Cadence
 *
 * Polled at the live cadence only while something is watching (`enabled`), and
 * the same query serves both the picker and the drawn chips: `queryKey` is per
 * device, so N chips from one device cost one request, not N.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capQueryUntyped } from './cap-query.js'
import { RECONCILE_MS } from './reconcile.js'
import { log } from '../lib/logger.js'
import { fetchDeviceLiveFields, type DeviceLiveField } from './live-fields.js'

/**
 * Reconcile cadence for live values. The MECHANISM is the shared subscription.
 *
 * This was 5 s, and that was the only way a pinned dB chip ever moved. It did
 * not need to be: every reading here comes from a sensor cap's `getStatus`
 * slice, and a slice write goes through `device-state-mirror.ts`, which emits
 * `device.state-changed` — the category `use-live-invalidation.ts` has been
 * subscribed to since the first migration. The event was already arriving; this
 * query simply was not listening to it.
 *
 * So `['v2','device-live-fields']` joins that map and the interval becomes the
 * D8 backstop for a dropped event, per `reconcile.ts`. A chip now moves when
 * the sensor moves rather than up to five seconds later, and costs one request
 * per five minutes instead of twelve per minute per device on screen.
 */
export const LIVE_FIELDS_POLL_MS = RECONCILE_MS

/**
 * Live fields for one device. Empty on an older hub, a device with no live
 * section, or any error — an absent catalogue shows an empty picker, never a
 * broken panel.
 */
export function useDeviceLiveFields(
  deviceId: number,
  enabled: boolean,
): UseQueryResult<readonly DeviceLiveField[]> {
  const { controller, state } = useConnection()
  return useQuery<readonly DeviceLiveField[]>({
    queryKey: ['v2', 'device-live-fields', deviceId],
    enabled: enabled && state === 'connected',
    // Paired with the interval on purpose: without it the global 5s
    // default makes this stale long before its own cadence, so every
    // remount refetches and the reconcile design does nothing.
    staleTime: LIVE_FIELDS_POLL_MS,
    refetchInterval: LIVE_FIELDS_POLL_MS,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) return []
      const client = system.trpcClient as unknown as Record<string, unknown>
      return fetchDeviceLiveFields(
        // untyped: cap, method and input are plain runtime strings (a plugin / addon-declared call) — there is no literal to check.
        (router, method, input) => capQueryUntyped(client, router, method, input),
        deviceId,
        // A device that DECLARES sensor caps but answered no status would
        // silently read as "publishes no live values" in the picker.
        (caps) => log.debug('live-fields', 'sensor caps bound but no status answered', { deviceId, caps }),
      )
    },
  })
}
