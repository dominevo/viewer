/**
 * use-intercom — the Intercom screen's state: support, the target list, this device's do-not-disturb switch and
 * the hold-to-talk machine. Every native call goes through the {@link IntercomPort}.
 */
import { useCallback, useEffect, useReducer, useState } from 'react'
import { AppState } from 'react-native'

import { log } from '../lib/logger.js'
import { loadIntercomPort, type IntercomPort } from './intercom-native.js'
import {
  TALK_IDLE,
  canBeCalled,
  holdsFloor,
  needsRejoin,
  supportOf,
  talkReducer,
  targetsOf,
  type IntercomRow,
  type IntercomSupport,
  type IntercomTargets,
  type TalkState,
} from './intercom-model.js'

export interface IntercomHandle {
  readonly support: IntercomSupport
  /** `null` until the first read settles. */
  readonly targets: IntercomTargets | null
  readonly doNotDisturb: boolean
  readonly joined: boolean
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

export function useIntercom(): IntercomHandle {
  const [port, setPort] = useState<IntercomPort | null>(null)
  const [support, setSupport] = useState<IntercomSupport>('checking')
  const [targets, setTargets] = useState<IntercomTargets | null>(null)
  const [doNotDisturb, setDnd] = useState(false)
  const [joined, setJoined] = useState(false)
  const [reads, setReads] = useState(0)
  const [talk, dispatch] = useReducer(talkReducer, TALK_IDLE)

  useEffect(() => {
    let cancelled = false
    void loadIntercomPort().then(async (loaded) => {
      const enabled = loaded.moduleAvailable ? await loaded.isEnabled().catch(() => false) : false
      if (cancelled) return
      setPort(loaded)
      setSupport(supportOf({ moduleAvailable: loaded.moduleAvailable, enabled }))
    })
    return () => {
      cancelled = true
    }
  }, [])

  const supported = support === 'supported'

  // Join (or rejoin) the channel, then read what this device may talk to and its own switch.
  useEffect(() => {
    if (port === null || !supported) return
    let cancelled = false
    void (async () => {
      try {
        if (needsRejoin(await port.token())) await port.rejoin()
        const [items, dnd, token] = await Promise.all([port.targets(), port.isDoNotDisturb(), port.token()])
        if (cancelled) return
        setJoined(!needsRejoin(token))
        setDnd(dnd)
        setTargets(targetsOf(items))
      } catch (error) {
        log.warn('intercom', 'could not read the walkie state', { error: error instanceof Error ? error.message : String(error) })
        if (!cancelled) setTargets({ status: 'unanswered' })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [port, supported, reads])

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
    targets,
    doNotDisturb,
    joined,
    canBeCalled: canBeCalled({ joined, doNotDisturb }),
    talk,
    press,
    release,
    dismissRefusal,
    setDoNotDisturb,
    refresh,
  }
}
