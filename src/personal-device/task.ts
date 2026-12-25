/**
 * Defines the background position task. Imported once from the app entry (`index.js`): a task must be defined in the
 * global scope of a module that runs at startup, including a wake the OS makes while the app is not open.
 *
 * Kept light on purpose: everything heavy loads inside the handler, so a binary without the native modules and
 * every ordinary launch pay nothing here.
 */
import { loadLocationNext, loadSignificantLocation, loadTaskManager } from './native.js'
import { attachSignificantDelivery } from './significant-delivery.js'
import { wakeStartedAt } from './wake-clock.js'

export const PERSONAL_DEVICE_TASK = 'dominevo.personal-device.position'
/** Enter/exit of the hub's places: a different task type, so a different name. */
export const PERSONAL_DEVICE_REGION_TASK = 'dominevo.personal-device.regions'

const taskManager = loadTaskManager()
const next = taskManager === null ? null : loadLocationNext()

/** expo-location's `GeofencingEventType`: Enter = 1, Exit = 2. */
const REGION_EVENT_ENTER = 1
const REGION_EVENT_EXIT = 2

if (taskManager !== null) {
  taskManager.defineTask<{ readonly eventType?: number; readonly region?: { readonly identifier?: string } }>(PERSONAL_DEVICE_REGION_TASK, async ({ data, error }) => {
    const startedAt = wakeStartedAt()
    const { log } = await import('../lib/logger.js')
    if (error !== null) {
      log.warn('personal-device', 'region monitoring error', { error: error.message })
      return
    }
    const crossing = data?.eventType === REGION_EVENT_ENTER ? 'enter' : data?.eventType === REGION_EVENT_EXIT ? 'exit' : null
    if (crossing === null) return
    try {
      const { handleRegionEvent } = await import('./runtime.js')
      await handleRegionEvent(crossing, data?.region?.identifier ?? null, startedAt)
    } catch (failure: unknown) {
      log.warn('personal-device', 'region event could not be handled', { error: failure instanceof Error ? failure.message : String(failure) })
    }
  })
}

if (next !== null) {
  next.defineLocationTask({
    taskName: PERSONAL_DEVICE_TASK,
    onPosition: (position) => {
      const startedAt = wakeStartedAt()
      void (async () => {
        const { handleBackgroundFix } = await import('./runtime.js')
        await handleBackgroundFix({
          latitude: position.coordinates.latitude,
          longitude: position.coordinates.longitude,
          accuracy: position.horizontalAccuracy,
          heading: position.heading,
          speed: position.speed,
          timestamp: position.timestamp,
          mocked: position.mocked,
        }, startedAt)
      })().catch(async (error: unknown) => {
        const { log } = await import('../lib/logger.js')
        log.warn('personal-device', 'background position could not be handled', { error: error instanceof Error ? error.message : String(error) })
      })
    },
    onError: (error) => {
      void import('../lib/logger.js').then(({ log }) => log.warn('personal-device', 'background position error', { error: error.message }))
    },
  })
}

// iOS: the native significant-change monitor feeds the same path as a position update (planning#1120).
const significant = loadSignificantLocation()
if (significant !== null) {
  void attachSignificantDelivery(significant, {
    keep: async (fixes) => (await import('./runtime.js')).keepFixes(fixes),
    send: async (startedAt) => (await import('./runtime.js')).sendTrail(startedAt),
    onError: (error: unknown) => {
      void import('../lib/logger.js').then(({ log }) => log.warn('personal-device', 'significant-change fix could not be handled', { error: error instanceof Error ? error.message : String(error) }))
    },
  })
}
