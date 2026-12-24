/**
 * Starts and stops what the OS delivers while the app is closed: movement updates and the places' regions
 * (`runtime.ts` says which sources there are and why).
 *
 * One change at a time, and each reads the plan when its turn comes: a start that was under way when the person
 * signed out ends before the stop, never after it.
 */
import { log } from '../lib/logger.js'
import { regionsFor, regionsKey, type DeliveryPlan, type MonitoredRegion, type Origin, type PlaceCircle } from './background-location.js'
import { loadLocation, loadLocationNext, loadSignificantLocation, personalDeviceSupported } from './native.js'
import { PERSONAL_DEVICE_REGION_TASK, PERSONAL_DEVICE_TASK } from './task.js'

type LocationModule = NonNullable<ReturnType<typeof loadLocation>>
type LocationNextModule = NonNullable<ReturnType<typeof loadLocationNext>>
type SignificantModule = NonNullable<ReturnType<typeof loadSignificantLocation>>

/** What should run now; null = not known, and then nothing is started or stopped. */
export type ReadPlan = () => Promise<DeliveryPlan | null>
/** The hub's places; null = they could not be read, which is not "there are none". */
export type ReadPlaces = () => Promise<readonly PlaceCircle[] | null>
export type DeliveryState = 'running' | 'stopped' | 'unknown'

const NOTHING: DeliveryPlan = { updates: false, regions: false }

let turns: Promise<unknown> = Promise.resolve()
/** Per process: the updates handle a previous build started ran the continuous profile; restart it once. */
let updatesVerified = false
/** The regions last handed to the OS in this process, as a key. */
let registeredRegions: string | null = null

function inTurn<R>(run: () => Promise<R>): Promise<R> {
  const next = turns.then(run, run)
  turns = next.catch(() => undefined)
  return next
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function syncUpdates(next: LocationNextModule, wanted: boolean): Promise<void> {
  const handle = new next.LocationUpdatesHandle(PERSONAL_DEVICE_TASK)
  const running = await handle.hasStarted()
  if (running && (!wanted || !updatesVerified)) await handle.stop()
  if (wanted && (!running || !updatesVerified)) await handle.withProfile(next.LocationProfile.LOW_POWER).start()
  updatesVerified = true
}

async function syncSignificant(native: SignificantModule, wanted: boolean): Promise<void> {
  const on = await native.isMonitoring()
  if (wanted && !on) await native.start()
  if (!wanted && on) await native.stop()
}

async function nearOrigin(Location: LocationModule): Promise<Origin | null> {
  const last = await Location.getLastKnownPositionAsync().catch(() => null)
  return last === null ? null : { latitude: last.coords.latitude, longitude: last.coords.longitude }
}

async function stopRegions(Location: LocationModule): Promise<void> {
  if (await Location.hasStartedGeofencingAsync(PERSONAL_DEVICE_REGION_TASK)) await Location.stopGeofencingAsync(PERSONAL_DEVICE_REGION_TASK)
  registeredRegions = null
}

async function applyRegions(Location: LocationModule, places: readonly PlaceCircle[]): Promise<void> {
  const { regions, dropped } = regionsFor(places, await nearOrigin(Location))
  if (dropped > 0) log.info('personal-device', 'more places than regions the phone can watch', { monitored: regions.length, dropped })
  if (regions.length === 0) return stopRegions(Location)
  await watchRegions(Location, regions)
}

async function watchRegions(Location: LocationModule, regions: readonly MonitoredRegion[]): Promise<void> {
  const key = regionsKey(regions)
  if (key === registeredRegions && (await Location.hasStartedGeofencingAsync(PERSONAL_DEVICE_REGION_TASK))) return
  await Location.startGeofencingAsync(PERSONAL_DEVICE_REGION_TASK, [...regions])
  registeredRegions = key
}

/** iOS with the native monitor: significant-change delivery replaces the low-power updates (never both). */
async function applyUpdates(next: LocationNextModule, wanted: boolean): Promise<void> {
  const significant = loadSignificantLocation()
  await syncUpdates(next, significant === null && wanted)
  if (significant !== null) await syncSignificant(significant, wanted)
}

/** Line the delivery up with the plan. The places are asked for between two turns: a slow hub holds nobody up. */
export async function lineUpDelivery(readPlan: ReadPlan, readPlaces: ReadPlaces): Promise<DeliveryState> {
  const next = loadLocationNext()
  const Location = loadLocation()
  if (next === null || Location === null || !personalDeviceSupported()) return 'stopped'
  const plan = await inTurn(async () => {
    const wanted = await readPlan()
    if (wanted === null) return null
    try {
      await applyUpdates(next, wanted.updates)
      return wanted
    } catch (error: unknown) {
      log.warn('personal-device', 'background position delivery could not be changed', { wanted: wanted.updates, error: errorText(error) })
      return NOTHING
    }
  })
  if (plan === null) return 'unknown'
  const places = plan.regions ? await readPlaces() : null
  await inTurn(async () => {
    const wanted = await readPlan()
    if (wanted === null) return
    try {
      if (!wanted.regions) await stopRegions(Location)
      else if (places !== null) await applyRegions(Location, places)
    } catch (error: unknown) {
      log.warn('personal-device', 'place monitoring could not be changed', { wanted: wanted.regions, error: errorText(error) })
    }
  })
  return plan.updates ? 'running' : 'stopped'
}

/**
 * Stop everything the OS delivers and delete the fixes native code still holds. Each part is tried whatever happens
 * to the others; rejects with the first failure. `stillWanted` is asked when the turn comes: a start for another hub
 * may have gone first.
 */
export async function stopDelivery(stillWanted: () => Promise<boolean>): Promise<void> {
  if (!personalDeviceSupported()) return
  const next = loadLocationNext()
  const Location = loadLocation()
  const significant = loadSignificantLocation()
  await inTurn(async () => {
    if (!(await stillWanted())) return
    const parts = await Promise.allSettled([
      next === null ? undefined : syncUpdates(next, false),
      Location === null ? undefined : stopRegions(Location),
      significant === null ? undefined : syncSignificant(significant, false).finally(() => significant.drainFixes()),
    ])
    const failed = parts.find((part) => part.status === 'rejected')
    if (failed !== undefined) throw failed.reason
  })
}
