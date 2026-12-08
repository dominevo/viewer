/**
 * The hubs the LAN announces, for the add-server / connect screen: a search
 * starts when the screen mounts, is bounded by a timeout, and `searchAgain`
 * re-runs it. A search that has not answered is `searching`, never `done` with
 * nothing — "none found" is only said after the browse ended.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  HUB_BROWSE_TIMEOUT_MS,
  INITIAL_HUB_SEARCH,
  UNSUPPORTED_HUB_SEARCH,
  withService,
  type HubBrowser,
  type HubSearchState,
} from './hub-discovery-model.js'
import { createHubBrowser } from './hub-discovery.js'

export interface HubDiscovery extends HubSearchState {
  readonly searchAgain: () => void
}

export interface UseHubDiscoveryOptions {
  /** Off when the screen already has an address (a link, a re-sign-in). */
  readonly enabled?: boolean
  /** The seam: specs pass a fake; the app passes nothing. */
  readonly createBrowser?: (() => HubBrowser) | null
  readonly timeoutMs?: number
}

export function useHubDiscovery({
  enabled = true,
  createBrowser = createHubBrowser,
  timeoutMs = HUB_BROWSE_TIMEOUT_MS,
}: UseHubDiscoveryOptions = {}): HubDiscovery {
  const supported = enabled && createBrowser !== null
  const [state, setState] = useState<HubSearchState>(supported ? INITIAL_HUB_SEARCH : UNSUPPORTED_HUB_SEARCH)
  const [round, setRound] = useState(0)
  const stopRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!supported || createBrowser === null) {
      setState(UNSUPPORTED_HUB_SEARCH)
      return
    }
    setState(INITIAL_HUB_SEARCH)
    let ended = false
    const browser = createBrowser()
    const end = (final: 'done' | 'failed'): void => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      browser.stop()
      // A hub found before a late error is still a hub: keep the list.
      setState((s) => ({ ...s, status: final === 'failed' && s.hubs.length === 0 ? 'failed' : 'done' }))
    }
    const timer = setTimeout(() => end('done'), timeoutMs)
    stopRef.current = () => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      browser.stop()
    }
    try {
      browser.start({
        onService: (service) => {
          if (!ended) setState((s) => withService(s, service))
        },
        onError: () => end('failed'),
        onDone: () => end('done'),
      })
    } catch {
      end('failed')
    }
    return () => stopRef.current?.()
  }, [supported, createBrowser, timeoutMs, round])

  const searchAgain = useCallback(() => setRound((r) => r + 1), [])
  return { ...state, searchAgain }
}
