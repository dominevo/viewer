/**
 * AssistantConsentHost — the ONE place the assistant's consent sheet is drawn (planning#1520), mounted once in the
 * shell's overlays. It also marks the life of the shell for the AI owner (`plugins/kit-ai-shell.ts`).
 *
 * - The owner holds at most one request; this host draws it. An app never mounts a sheet of its own.
 * - The sheet is opened by an app's `requestConsent`, which the contract allows only from a tap, and by a chat the hub
 *   stopped before somebody the person has not agreed to, or who would be given the data of the house.
 * - Every closing that is not the Continue button is `declined`: the backdrop, the back gesture, Not now.
 * - The last request stays mounted, hidden, so the sheet animates out; the owner does not present the next one
 *   until that dismissal had its time (`MODAL_DISMISS_SETTLE_MS`).
 * - Unmounting (sign out, hub switch) declines an open request, cancels every run and disposes the engines. A
 *   hook that outlives this host starts them again (`plugins/kit-ai.ts`).
 *
 * Mounting it costs a person who never uses the assistant nothing. It tells the owner who is signed in, and the
 * owner only remembers that: no engine is loaded, no stored choice or consent is read, no timer is armed and no
 * line is written until an app uses the hook or the Assistant page opens (`shell.start()`). Unmounting a host
 * whose shell was never started does nothing either.
 */
import React, { useEffect, useState, useSyncExternalStore } from 'react'

import { kitAiShell, useKitAiPerson } from '../plugins/kit-ai.js'
import { AssistantConsentSheet } from './AssistantConsentSheet.js'

export function AssistantConsentHost(): React.JSX.Element | null {
  const shell = kitAiShell()
  useKitAiPerson(shell)
  useEffect(() => {
    shell.setSheetHost(true)
    return () => {
      shell.setSheetHost(false)
      shell.stop()
    }
  }, [shell])
  const request = useSyncExternalStore(shell.subscribeSheet, shell.sheet, shell.sheet)
  const [last, setLast] = useState(request)
  if (request !== null && request !== last) setLast(request)
  const drawn = request ?? last
  if (drawn === null) return null
  return (
    <AssistantConsentSheet
      visible={request !== null}
      facts={drawn}
      onAnswer={(answer) => shell.answerSheet(drawn.id, answer)}
      testID="assistant-consent"
    />
  )
}
