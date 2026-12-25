import { useCallback, useEffect, useState } from 'react'
import { Platform } from 'react-native'

import { log } from '../lib/logger.js'
import { parseWatchDesignsState, type WatchDesignsSend } from './watch-designs-state.js'

const SCOPE = 'watch:designs'

export interface WatchDesignsSendControl {
  /** False off iOS and on a binary that cannot tell: the page then shows no row. */
  readonly available: boolean
  /** Null when no list was ever sent. */
  readonly last: WatchDesignsSend | null
  readonly sending: boolean
  readonly sendAgain: () => void
}

/** The last send of the watch designs, live while mounted, and a way to send them again. */
export function useWatchDesignsSend(): WatchDesignsSendControl {
  const [available, setAvailable] = useState(false)
  const [last, setLast] = useState<WatchDesignsSend | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    const read = async (): Promise<void> => {
      const kit = await import('dominevo-push-kit')
      if (cancelled || !kit.canSendWatchDesigns) return
      let heard = false
      unsubscribe = kit.subscribeWatchProbeResults((body) => {
        const next = parseWatchDesignsState(body)
        if (next === null) return
        heard = true
        setLast(next)
      })
      const initial = parseWatchDesignsState(await kit.watchDesignsState())
      if (cancelled) return
      // An event heard meanwhile is newer than this answer.
      if (!heard) setLast(initial)
      setAvailable(true)
    }
    read().catch((error: unknown) => log.warn(SCOPE, `state not read: ${String(error)}`))
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  const sendAgain = useCallback(() => {
    const send = async (): Promise<void> => {
      setSending(true)
      try {
        const kit = await import('dominevo-push-kit')
        const next = parseWatchDesignsState(await kit.sendWatchDesigns())
        // Never undoes a delivery already heard for this same send.
        if (next !== null) setLast((current) => (current !== null && current.sentAt >= next.sentAt ? current : next))
      } catch (error: unknown) {
        log.warn(SCOPE, `not sent: ${String(error)}`)
        setLast({ status: 'failed', sentAt: Date.now() })
      } finally {
        setSending(false)
      }
    }
    void send()
  }, [])

  return { available, last, sending, sendAgain }
}
