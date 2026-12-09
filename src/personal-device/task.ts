/**
 * Defines the background position task. Imported once from the app entry (`index.js`): a task must be defined in the
 * global scope of a module that runs at startup, including a wake the OS makes while the app is not open.
 *
 * Kept light on purpose: everything heavy loads inside the handler, so a binary without the native modules and
 * every ordinary launch pay nothing here.
 */
import { loadLocationNext, loadTaskManager } from './native.js'

export const PERSONAL_DEVICE_TASK = 'dominevo.personal-device.position'

const next = loadTaskManager() === null ? null : loadLocationNext()

if (next !== null) {
  next.defineLocationTask({
    taskName: PERSONAL_DEVICE_TASK,
    onPosition: (position) => {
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
        })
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
