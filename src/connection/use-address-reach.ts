/**
 * Which of the addresses on screen answer, one probe each, one after the other (a burst of TLS
 * handshakes from a phone is what the connection diagnosis avoids too). The probe is
 * `probeCandidate` — the one the connection race uses — so the dot and the sign-in agree.
 */
import { useEffect, useRef, useState } from 'react'

import { probeCandidate, probeFailureHint, type CandidateProbeDeps, type CandidateProbeResult } from './candidate-probe.js'
import { HUB_PICK_TIMEOUT_MS } from './hub-reach.js'
import type { Reach } from './hub-addresses.js'

/** A probe's verdict. A certificate refusal is its own word: the https LAN chip shows a lock for it. */
export function reachOf(result: CandidateProbeResult): Reach {
  if (result.ok) return 'ok'
  return probeFailureHint(result) === 'TLS/certificate' ? 'tls' : 'fail'
}

/** `unknown` until the address is probed; an address leaving the list keeps its verdict. */
export function useAddressReach(urls: readonly string[], deps: CandidateProbeDeps): Readonly<Record<string, Reach>> {
  const [reach, setReach] = useState<Readonly<Record<string, Reach>>>({})
  const asked = useRef(new Set<string>())
  const done = useRef(new Set<string>())
  const key = urls.join('\n')
  useEffect(() => {
    const fresh = urls.filter((u) => !asked.current.has(u))
    if (fresh.length === 0) return undefined
    for (const u of fresh) asked.current.add(u)
    let stale = false
    void (async () => {
      for (const url of fresh) {
        const verdict = reachOf(await probeCandidate(url, HUB_PICK_TIMEOUT_MS, deps))
        if (stale) return
        done.current.add(url)
        setReach((prev) => ({ ...prev, [url]: verdict }))
      }
    })()
    return () => {
      stale = true
      // An unfinished probe is asked again by the next run.
      for (const u of fresh) if (!done.current.has(u)) asked.current.delete(u)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `deps` is a stable I/O seam; the list is its key
  }, [key])
  return reach
}
