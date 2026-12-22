/**
 * useKitWalkie — the walkie-talkie for an Intercom app (host API 24, planning#1475): the targets, hold to talk and the
 * state, over the host's own `useIntercom`. The native engine and the audio claim stay in the host (the claim is taken
 * for as long as this hook's talk holds the floor, and the host's `WalkieAudioClaim` keeps it for incoming voice); the
 * push-kit module is never handed out.
 */
import { useCallback, useMemo } from 'react'

import { useIntercom } from '../intercom/use-intercom.js'
import { kitSupportOf, kitTalkOf, kitTargetsOf, rowByKey, type KitWalkie } from './kit-walkie-model.js'

export function useKitWalkie(): KitWalkie {
  const handle = useIntercom()
  const { support, unsupportedWhy, registration, targets, doNotDisturb, canBeCalled, talk, press, release, dismissRefusal, setDoNotDisturb, refresh } = handle
  const kitSupport = useMemo(() => kitSupportOf({ support, unsupportedWhy }), [support, unsupportedWhy])
  const kitTargets = useMemo(() => kitTargetsOf(targets), [targets])
  const kitTalk = useMemo(() => kitTalkOf(talk), [talk])
  const pressKey = useCallback(
    (key: string) => {
      const row = rowByKey(targets, key)
      if (row !== undefined) press(row)
    },
    [targets, press],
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
