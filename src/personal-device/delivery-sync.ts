/**
 * Starts and stops what the OS delivers while the app is closed: movement updates and the places' regions
 * (`runtime.ts` says which sources there are and why).
 *
 * One change at a time, and each reads the plan when its turn comes: a start that was under way when the person
 * signed out ends before the stop, never after it.
 */
import { log } from '../lib/logger.js'
import { regionsFor, regionsKey, type DeliveryPlan, type MonitoredRegion, type Origin, type PlaceCircle } from './background-location.js'
import { readDeliveryOwner, writeDeliveryOwner } from './delivery-owner.js'
import { loadLocation, loadLocationNext, loadSignificantLocation, personalDeviceSupported } from './native.js'
import { PERSONAL_DEVICE_REGION_TASK, PERSONAL_DEVICE_TASK } from './task.js'
import { trailUploads } from './trail-upload.js'

type LocationModule = NonNullable<ReturnType<typeof loadLocation>>
type LocationNextModule = NonNullable<ReturnType<typeof loadLocationNext>>
type SignificantModule = NonNullable<ReturnType<typeof loadSignificantLocation>>

export interface HubDeliveryPlan extends DeliveryPlan {
  /** The hub it is for. */
  readonly serverId: string
}

/** What should run now; null = not known, and then nothing is started or stopped. */
export type ReadPlan = () => Promise<HubDeliveryPlan | null>
/** The hub's places; null = they could not be read, which is not "there are none". */
export type ReadPlaces = () => Promise<readonly PlaceCircle[] | null>
export type DeliveryState = 'running' | 'stopped' | 'unknown'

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

/** Everything the OS delivers, and the fixes native code still holds. Each part is tried whatever happens to the others. */
async function stopNative(): Promise<void> {
  const next = loadLocationNext()
  const Location = loadLocation()
  const significant = loadSignificantLocation()
  const parts = await Promise.allSettled([
    next === null ? undefined : syncUpdates(next, false),
    Location === null ? undefined : stopRegions(Location),
    significant === null ? undefined : syncSignificant(significant, false).finally(() => significant.drainFixes()),
  ])
  const failed = parts.find((part) => part.status === 'rejected')
  if (failed !== undefined) throw failed.reason
}

/**
 * Makes the delivery `serverId`'s, before anything is started for it; rejects when that cannot be noted, and then
 * nothing may start. What still runs for the hub before is stopped first. When that fails the start goes on: `since`
 * keeps the positions native code could not give up away from the new hub. An upload iOS still has for the hub before
 * ends too: there is room for one only, and its positions are still in that hub's trail.
 */
async function takeOver(serverId: string): Promise<void> {
  const owner = await readDeliveryOwner()
  if (owner?.serverId === serverId) return
  // A build without the record started it, or nobody did: there is no hub before to tell apart.
  if (owner === null) return writeDeliveryOwner({ serverId, since: 0 })
  await stopNative().catch((error: unknown) =>
    log.warn('personal-device', 'the delivery of the hub before could not be stopped: its positions are dropped as they arrive', { error: errorText(error) }),
  )
  if (owner.serverId !== null) {
    await trailUploads.cancel(owner.serverId).catch((error: unknown) =>
      log.warn('personal-device', 'the upload for the hub before could not be cancelled', { error: errorText(error) }),
    )
  }
  await writeDeliveryOwner({ serverId, since: Date.now() })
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
      if (wanted.updates || wanted.regions) await takeOver(wanted.serverId)
      await applyUpdates(next, wanted.updates)
      return wanted
    } catch (error: unknown) {
      log.warn('personal-device', 'background position delivery could not be changed', { wanted: wanted.updates, error: errorText(error) })
      return { ...wanted, updates: false, regions: false }
    }
  })
  if (plan === null) return 'unknown'
  const places = plan.regions ? await readPlaces() : null
  await inTurn(async () => {
    const wanted = await readPlan()
    // Another hub is loaded by now: these are not its places, and it lines its own up.
    if (wanted === null || wanted.serverId !== plan.serverId) return
    try {
      if (!wanted.regions) await stopRegions(Location)
      // Loaded again after another hub took over: a sign-out would not stop what is watched for it now.
      else if (places !== null && (await readDeliveryOwner())?.serverId === wanted.serverId) await applyRegions(Location, places)
    } catch (error: unknown) {
      log.warn('personal-device', 'place monitoring could not be changed', { wanted: wanted.regions, error: errorText(error) })
    }
  })
  return plan.updates ? 'running' : 'stopped'
}

/**
 * Stop everything the OS delivers and delete the fixes native code still holds, for a hub the person left; rejects
 * with the first failure. Nothing to do once another hub took the delivery over: `takeOver` dealt with this one's.
 * Asked when the turn comes, because a start may be under way.
 */
export async function stopDelivery(serverId: string): Promise<void> {
  if (!personalDeviceSupported()) return
  await inTurn(async () => {
    const owner = (await readDeliveryOwner())?.serverId ?? null
    if (owner !== null && owner !== serverId) return
    await stopNative()
    await writeDeliveryOwner({ serverId: null, since: Date.now() })
  })
}
