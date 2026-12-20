/**
 * CalendarAccessGate — the calendar widget's two hand-offs to the app (planning#1364).
 *
 *  - It stamps the hub the widget reads with, so the widget never falls back to another hub's credential.
 *  - It asks ONCE whether the iPhone's calendars may be shown too. The widget cannot ask, so it leaves a note when it
 *    first runs; the next time the app is in front, this gate reads the note and asks ("Consenti" / "Solo hub").
 *    "Consenti" opens the system prompt; "Solo hub" is remembered and never asked again. A denied system answer
 *    leaves the widget on the hub's calendars, with no further prompt.
 *
 * iOS only, and a no-op on a binary built before the calendar widget. Renders nothing.
 */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { AppState, Platform } from 'react-native'
import { useConfirm } from '../components/ui/confirm.js'
import { log } from '../lib/logger.js'
import { useRegisteredSlotHubKey } from '../notifications/registration/use-registered-slot.js'
import { useActiveServerId } from '../store/server-scope.js'

/** Let the first screen paint before a dialog asks for attention. */
const ASK_DELAY_MS = 2_500

export function CalendarAccessGate() {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const hubKey = useActiveServerId()
  const askingRef = useRef(false)

  // The slot the credential was registered in, not the one the server key would name (planning#1364); it is read
  // again when a registration lands.
  const slotHubKey = useRegisteredSlotHubKey(hubKey)

  // The hub the widget belongs to.
  useEffect(() => {
    if (Platform.OS !== 'ios' || slotHubKey === undefined) return
    void (async () => {
      try {
        await (await import('dominevo-push-kit')).writeCalendarHub(slotHubKey)
      } catch (err) {
        log.debug('app', 'calendar widget hub stamp failed', { error: err instanceof Error ? err.message : String(err) })
      }
    })()
  }, [slotHubKey])

  // The one ask, whenever the app comes to the front with a calendar widget placed.
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    let cancelled = false
    const ask = async () => {
      if (askingRef.current) return
      askingRef.current = true
      try {
        const kit = await import('dominevo-push-kit')
        const state = await kit.readCalendarAccessState()
        if (cancelled || state === null || !state.shouldAsk) return
        const allow = await confirm({
          title: t('v2.calendarAccess.title'),
          message: t('v2.calendarAccess.body'),
          confirmLabel: t('v2.calendarAccess.allow'),
          cancelLabel: t('v2.calendarAccess.hubOnly'),
        })
        if (allow) await kit.requestCalendarAccess()
        else await kit.chooseCalendarHubOnly()
      } catch (err) {
        log.debug('app', 'calendar access ask failed', { error: err instanceof Error ? err.message : String(err) })
      } finally {
        askingRef.current = false
      }
    }
    const timer = setTimeout(() => void ask(), ASK_DELAY_MS)
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void ask()
    })
    return () => {
      cancelled = true
      clearTimeout(timer)
      subscription.remove()
    }
  }, [confirm, t])

  return null
}
