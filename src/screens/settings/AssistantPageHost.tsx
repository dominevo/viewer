/**
 * AssistantPageHost — feeds the Assistant page from the shell's AI owner (planning#1520). The page itself
 * (`AssistantPage.tsx`) stays presentational; nothing of its layout is decided here.
 *
 * Opening the page is one of the two things that load the engines (the other is an app using `useKitAi()`).
 * Nothing is drawn until the person's choice was read: a switch showing the defaults over an unread choice would
 * store them at the first tap. The rows follow the owner's revision, so a model that becomes ready shows by itself.
 *
 * Not reachable while `ASSISTANT_PAGE_LISTED` is off.
 */
import React, { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import { assistantEngineRows, type AssistantEngineRows } from '../../assistant/assistant-engine-rows.js'
import { languageName } from '../../media/media-tracks.js'
import { kitAiShell, useKitAiPerson, useKitAiRevision } from '../../plugins/kit-ai.js'
import type { KitAiSchema } from '../../plugins/kit-ai-hub.js'
import type { AiShell } from '../../plugins/kit-ai-shell.js'
import { AssistantPage } from './AssistantPage.js'

/** The rows as the engines are at that revision: the number is what makes a later read a new one. */
const rowsAt = (shell: AiShell<KitAiSchema>, _revision: number, enabled: boolean): AssistantEngineRows => assistantEngineRows(shell.snapshots(), enabled)

export function AssistantPageHost(): React.JSX.Element | null {
  const shell = kitAiShell()
  const { i18n } = useTranslation()
  useKitAiPerson(shell)
  useEffect(() => shell.start(), [shell])
  const revision = useKitAiRevision(shell)
  const settings = useSyncExternalStore(shell.subscribe, shell.choice, shell.choice)
  const enabled = settings?.enabled ?? false
  const rows = useMemo(() => rowsAt(shell, revision, enabled), [shell, revision, enabled])
  if (settings === null) return null
  return (
    <AssistantPage
      settings={settings}
      onEnabledChange={(enabled) => void shell.saveChoice({ ...settings, enabled })}
      onEngineChoiceChange={(engineChoice) => void shell.saveChoice({ ...settings, engineChoice })}
      deviceText={rows.deviceText}
      deviceTranslation={rows.deviceTranslation}
      translationLanguages={rows.translationTags.map((tag) => languageName(tag, i18n.language) ?? tag)}
      hub={rows.hub}
    />
  )
}
