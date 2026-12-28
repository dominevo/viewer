/**
 * The first-run setup is offered once per sign-in (planning#1422). It counts as offered when its page has been up, not when
 * it was asked for: another navigation of the launch can take an asked page away before anyone saw it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePathname } from 'expo-router'
import { create } from 'zustand'

import { log } from '../lib/logger.js'
import { openPageOverApps } from '../plugins/kit-viewer-page.js'
import { PERSONAL_DEVICE_SETUP_ROUTE } from '../screens/settings/PersonalDeviceSection.js'

interface SetupOpenings {
  /** How often the page came up, whoever opened it. */
  readonly openings: number
}

const useSetupOpenings = create<SetupOpenings>(() => ({ openings: 0 }))

/** Called by the page itself. */
export function useSetupPageUp(): void {
  useLayoutEffect(() => useSetupOpenings.setState(({ openings }) => ({ openings: openings + 1 })), [])
}

/** How long the setup may still be on its way after another page took the place of the one it was asked from. */
export const SETUP_LOST_MS = 1_000

export interface SetupOfferInput {
  readonly signedIn: boolean
  /** The phone of this person is not set up, and the launch moves nothing any more. */
  readonly due: boolean
}

export function useSetupOffer({ signedIn, due }: SetupOfferInput): void {
  const pathname = usePathname()
  const openings = useSetupOpenings((s) => s.openings)
  // The count of the first render: a page that comes up in the same commit is one more.
  const openedBefore = useRef(openings)
  const askedFrom = useRef<string | null>(null)
  const [lost, setLost] = useState(0)

  useEffect(() => {
    if (!signedIn) {
      // A later sign-in (maybe another user) is offered the setup again.
      openedBefore.current = openings
      askedFrom.current = null
      return undefined
    }
    if (!due || openings !== openedBefore.current) return undefined
    if (askedFrom.current === null) {
      askedFrom.current = pathname
      openPageOverApps(PERSONAL_DEVICE_SETUP_ROUTE)
      return undefined
    }
    if (askedFrom.current === pathname) return undefined
    const timer = setTimeout(() => {
      log.info('personal-device', 'the setup was asked for and never came up: asked again', { from: askedFrom.current, at: pathname })
      askedFrom.current = null
      setLost((n) => n + 1)
    }, SETUP_LOST_MS)
    return () => clearTimeout(timer)
  }, [signedIn, due, openings, pathname, lost])
}
