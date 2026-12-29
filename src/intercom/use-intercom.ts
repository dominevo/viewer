/**
 * use-intercom — the Intercom screen's state: support, the target list, this device's do-not-disturb switch and
 * the hold-to-talk machine. Every native call goes through the {@link IntercomPort}.
 */
import { useCallback, useEffect, useReducer, useState } from 'react'
import { AppState, Platform } from 'react-native'

import { log } from '../lib/logger.js'
import { useAudioClaim } from '../audio/use-audio-claim.js'
import { loadIntercomPort, readPersonalDeviceId, type IntercomPort } from './intercom-native.js'
import {
  TALK_IDLE,
  holdsFloor,
  registrationOf,
  supportOf,
  unsupportedWhyOf,
  type IntercomUnsupportedWhy,
  type IntercomRegistration,
  talkReducer,
  targetsOf,
  type IntercomRow,
  type IntercomSupport,
  type IntercomTargets,
  type TalkState,
} from './intercom-model.js'

export interface IntercomHandle {
  readonly support: IntercomSupport
  /** Why `support` is `unsupported`; `null` while checking or when supported. */
  readonly unsupportedWhy: IntercomUnsupportedWhy | null
  /** Whether this phone is a personal device on the hub; `null` until the read answers. */
  readonly registration: IntercomRegistration | null
  /** `null` until the first read settles. */
  readonly targets: IntercomTargets | null
  readonly doNotDisturb: boolean
  /** Other devices can call this one: it is a registered personal device and not in do-not-disturb. */
  readonly canBeCalled: boolean
  readonly talk: TalkState
  readonly press: (row: IntercomRow) => void
  readonly release: () => void
  readonly dismissRefusal: () => void
  readonly setDoNotDisturb: (enabled: boolean) => void
  readonly refresh: () => void
}

let supportRead: Promise<IntercomSupport> | null = null

/** One read per app run: the drawer and the screen both ask, and the binary does not change under them. */
function sharedSupport(): Promise<IntercomSupport> {
  supportRead ??= loadIntercomPort().then(async (port) =>
    supportOf({ moduleAvailable: port.moduleAvailable, enabled: port.moduleAvailable ? await port.isEnabled().catch(() => false) : false }),
  )
  return supportRead
}

/** Whether this binary can run the walkie at all: what the drawer entry and the screen both ask. */
export function useWalkieSupport(): IntercomSupport {
  const [support, setSupport] = useState<IntercomSupport>('checking')
  useEffect(() => {
    let cancelled = false
    sharedSupport()
      .then((next) => {
        if (!cancelled) setSupport(next)
      })
      .catch(() => {
        if (!cancelled) setSupport('unsupported')
      })
    return () => {
      cancelled = true
    }
  }, [])
  return support
}

interface HubTargets {
  readonly hubId: string | null
  readonly value: IntercomTargets
}

/**
 * `hubId` names the hub whose rows the handle may show: the rows read for another hub are not returned, in the render
 * the id changes, and a read that was started for the old hub cannot fill the new one. The screen has one hub and omits it.
 */
export function useIntercom(hubId: string | null = null): IntercomHandle {
  const [port, setPort] = useState<IntercomPort | null>(null)
  const [support, setSupport] = useState<IntercomSupport>('checking')
  const [unsupportedWhy, setUnsupportedWhy] = useState<IntercomUnsupportedWhy | null>(null)
  const [read, setRead] = useState<HubTargets | null>(null)
  const targets = read !== null && read.hubId === hubId ? read.value : null
  const [doNotDisturb, setDnd] = useState(false)
  const [registration, setRegistration] = useState<IntercomRegistration | null>(null)
  const [reads, setReads] = useState(0)
  const [talk, dispatch] = useReducer(talkReducer, TALK_IDLE)

  useEffect(() => {
    let cancelled = false
    void loadIntercomPort().then(async (loaded) => {
      const enabled = loaded.moduleAvailable ? await loaded.isEnabled().catch(() => false) : false
      if (cancelled) return
      setPort(loaded)
      const next = supportOf({ moduleAvailable: loaded.moduleAvailable, enabled })
      setSupport(next)
      setUnsupportedWhy(next === 'unsupported' ? unsupportedWhyOf({ platform: Platform.OS, moduleAvailable: loaded.moduleAvailable }) : null)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const supported = support === 'supported'

  // Is this phone a personal device on the hub? The hub lists the app to everyone, so the screen has to ask.
  useEffect(() => {
    if (!supported) return
    let cancelled = false
    readPersonalDeviceId()
      .then(registrationOf)
      .catch((error: unknown) => {
        log.warn('intercom', 'could not read the personal device registration', { error: error instanceof Error ? error.message : String(error) })
        return registrationOf(undefined)
      })
      .then((next) => {
        if (!cancelled) setRegistration(next)
      })
    return () => {
      cancelled = true
    }
  }, [supported])

  // Read what this device may talk to and its own switch.
  useEffect(() => {
    // Not before the registration answered: an unregistered phone has no personal device to call the hub as.
    if (port === null || !supported || registration === null || registration === 'missing') return
    let cancelled = false
    void (async () => {
      try {
        const [items, dnd] = await Promise.all([port.targets(), port.isDoNotDisturb()])
        if (cancelled) return
        setDnd(dnd)
        setRead({ hubId, value: targetsOf(items) })
      } catch (error) {
        log.warn('intercom', 'could not read the walkie state', { error: error instanceof Error ? error.message : String(error) })
        if (!cancelled) setRead({ hubId, value: { status: 'unanswered' } })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [port, supported, registration, reads, hubId])

  const target = talk.phase === 'starting' ? talk.target : null
  useEffect(() => {
    if (port === null || target === null) return
    let cancelled = false
    void port
      .start(target.ref)
      .catch(() => false)
      .then((ok) => {
        if (!cancelled) dispatch({ type: 'started', ok })
      })
    return () => {
      cancelled = true
    }
  }, [port, target])

  // The floor is released whenever this screen stops holding it: a lifted finger, an end, a refusal, leaving the screen.
  const onFloor = holdsFloor(talk)
  useAudioClaim('walkie', onFloor)
  useEffect(() => {
    if (port === null || !onFloor) return
    return () => {
      void port.stop().catch((error: unknown) => {
        log.warn('intercom', 'stop talk failed', { error: error instanceof Error ? error.message : String(error) })
      })
    }
  }, [port, onFloor])

  useEffect(() => {
    if (port === null) return
    return port.onEvent('onWalkieEnded', () => {
      dispatch({ type: 'ended' })
      // An end that overtakes the start's answer keeps the state waiting; the microphone must not wait with it.
      void port.stop().catch(() => undefined)
    })
  }, [port])

  // A finger held while the app leaves the foreground never gets its release: let go of the floor.
  useEffect(() => {
    if (!onFloor) return
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') dispatch({ type: 'release' })
    })
    return () => subscription.remove()
  }, [onFloor])

  const press = useCallback((row: IntercomRow) => dispatch({ type: 'press', row }), [])
  const release = useCallback(() => dispatch({ type: 'release' }), [])
  const dismissRefusal = useCallback(() => dispatch({ type: 'dismiss' }), [])
  const refresh = useCallback(() => setReads((n) => n + 1), [])
  const setDoNotDisturb = useCallback(
    (enabled: boolean) => {
      if (port === null) return
      setDnd(enabled)
      void port.setDoNotDisturb(enabled).catch((error: unknown) => {
        log.warn('intercom', 'do-not-disturb could not be written', { error: error instanceof Error ? error.message : String(error) })
        setDnd(!enabled)
      })
    },
    [port],
  )

  return {
    support,
    unsupportedWhy,
    registration,
    targets,
    doNotDisturb,
    canBeCalled: registration === 'registered' && !doNotDisturb,
    talk,
    press,
    release,
    dismissRefusal,
    setDoNotDisturb,
    refresh,
  }
}
