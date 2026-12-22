/**
 * useKitWalkie — the walkie-talkie for an Intercom app (host API 24, planning#1475): the targets, hold to talk and the
 * state, over the host's own `useIntercom`. The native engine and the audio claim stay in the host (the claim is taken
 * for as long as this hook's talk holds the floor, and the host's `WalkieAudioClaim` keeps it for incoming voice); the
 * push-kit module is never handed out.
 *
 * The floor is given back, and the audio claim with it, on every way the app can stop being the one in front of the
 * person: a lifted finger (`release`), unmount and the application leaving the foreground (`useIntercom`), the app's
 * frame being hidden while still mounted (a kept frame), and the active hub changing. A hidden frame cannot start a
 * talk (`press` is refused), and the rows always belong to the current hub.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'

import { useServer } from '../app/ServerProvider.js'
import { useIntercom } from '../intercom/use-intercom.js'
import { useKitFrameActive } from './kit-frame.js'
import { kitSupportOf, kitTalkOf, kitTargetsOf, rowByKey, type KitWalkie } from './kit-walkie-model.js'

export function useKitWalkie(): KitWalkie {
  const serverId = useServer().server?.id ?? null
  const handle = useIntercom(serverId)
  const { support, unsupportedWhy, registration, targets, doNotDisturb, canBeCalled, talk, press, release, dismissRefusal, setDoNotDisturb, refresh } = handle
  const frameActive = useKitFrameActive()
  useEffect(() => {
    if (!frameActive) release()
  }, [frameActive, release])
  const hubRef = useRef(serverId)
  useEffect(() => {
    if (hubRef.current === serverId) return
    hubRef.current = serverId
    // A floor held on the old hub is not this person's to keep; the rows are re-read for the new hub by `useIntercom`.
    release()
  }, [serverId, release])
  const kitSupport = useMemo(() => kitSupportOf({ support, unsupportedWhy }), [support, unsupportedWhy])
  const kitTargets = useMemo(() => kitTargetsOf(targets), [targets])
  const kitTalk = useMemo(() => kitTalkOf(talk), [talk])
  const pressKey = useCallback(
    (key: string) => {
      if (!frameActive) return
      const row = rowByKey(targets, key)
      if (row !== undefined) press(row)
    },
    [frameActive, targets, press],
  )
  return useMemo(
    () => ({
      support: kitSupport,
      registration: registration ?? 'pending',
      targets: kitTargets,
      doNotDisturb,
      canBeCalled,
      talk: kitTalk,
      press: pressKey,
      release,
      dismissRefusal,
      setDoNotDisturb,
      refresh,
    }),
    [kitSupport, registration, kitTargets, doNotDisturb, canBeCalled, kitTalk, pressKey, release, dismissRefusal, setDoNotDisturb, refresh],
  )
}
