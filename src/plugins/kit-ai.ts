/**
 * kit-ai — the shell's AI hook `useKitAi()` (planning#1520, host API 27), over the ONE owner of `kit-ai-shell.ts`.
 *
 * The owner is a module singleton made on first use: one per shell, whatever the number of apps or mounts. Making
 * it loads nothing native and reads no store; the engines are loaded, and the person's choice and consent read,
 * by the first hook that mounts, the first verb, or the Assistant page (`shell.start()`). They are disposed when
 * the shell's host (`assistant/AssistantConsentHost.tsx`) unmounts; a hook still mounted then starts them again.
 *
 * What the hook adds to the owner is the frame's life:
 * - the hook attaches one app handle while its component is mounted and detaches it on unmount;
 * - `useKitFrameActive()` (the frame is the visible app, and the shell is not in the background) is passed on, so
 *   a hidden or backgrounded app has its runs cancelled and starts none;
 * - the person is the hub AND the signed-in user (`assistantPerson`): a change of either is told to the owner,
 *   which cancels every run and declines an open consent sheet;
 * - the hub engine (`kit-ai-hub-engine.ts`) is told the connection it may call through (`aiHubLinkOf`): the hub's
 *   client, whether it is connected, and the person. While the Assistant page is not offered it is told nothing.
 * Nothing returned here throws, also before the component is mounted or after it is gone.
 *
 * `openSettings()` goes to the shell's Assistant page ONLY while that page is offered (`ASSISTANT_PAGE_LISTED` and
 * the platform lists it). While it is hidden no route resolves to it (`resolvePage` falls back to the settings
 * list), so the call opens nothing and writes one line instead: sending the person to a list without the row they
 * were promised would be worse than doing nothing.
 *
 * The same answer gates the engines (`kitAiEngines`): while the page is not offered the person has nowhere to turn
 * the assistant off, so the shell assembles no engine, the native module is not looked for, and every app is told
 * `unavailable: not-supported`. Listing the page is the one change that turns both on.
 */
import { router } from 'expo-router'
import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform } from 'react-native'

import { asyncKvStore } from '../app/kv-async-storage.js'
import { assistantConsentStore } from '../app/person-consent.js'
import { useServer } from '../app/ServerProvider.js'
import { useAssistantDeviceWord } from '../assistant/use-assistant-device.js'
import { useOptionalConnection } from '../connection/ConnectionProvider.js'
import { useLiveSystem } from '../connection/use-live-system.js'
import type { ConnState } from '../connection/recheck-policy.js'
import { useMe } from '../data/use-me.js'
import { log } from '../lib/logger.js'
import { ASSISTANT_PAGE_LISTED, appPagesFor, pageHref } from '../screens/settings/settings-pages.js'
import { assistantPerson, createAssistantSettingsPort } from '../store/assistant-settings.js'
import { loadAppleAiNative } from './kit-ai-apple.js'
import type { AiAbilityChoiceFacts } from './kit-ai-chat-choices.js'
import { assembleAiEngines, type AiShellEngines } from './kit-ai-engines.js'
import { AI_HUB_SEAM, type KitAiSchema } from './kit-ai-hub.js'
import { aiHubAccess } from './kit-ai-hub-access.js'
import { aiHubLink, isAiHubClient, NO_AI_HUB_LINK, type AiHubLinkState } from './kit-ai-hub-link.js'
import type { AiLogSink } from './kit-ai-log.js'
import { createAiShell, type AiShell, type AiShellApp } from './kit-ai-shell.js'
import type { AiAbilityChoices, AiAvailability, AiChatRequirement, AiDone, AiFailure, AiRun, KitAi } from './kit-ai-types.js'
import { KitFrameContext, useKitFrameActive } from './kit-frame.js'
import { useFrameShown } from './kit-viewer-page.js'

/** The scope the assistant's lines are written under; shipped with debug mode off (`lib/logger.ts`). */
export const AI_LOG_SCOPE = 'ai'

const aiLog: AiLogSink = (message, data) => log.info(AI_LOG_SCOPE, message, data)

const realTimers = {
  set(run: () => void, ms: number): () => void {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
}

const stopNothing = (): void => undefined
const NO_ENGINES: AiShellEngines<KitAiSchema> = { engines: [], subscribe: () => stopNothing, use: stopNothing, dispose: stopNothing }

/** Whether the shell has an Assistant page to open. */
export function assistantPageOffered(os: string = Platform.OS, listed: boolean = ASSISTANT_PAGE_LISTED): boolean {
  return listed && appPagesFor(os, listed).includes('assistant')
}

/**
 * The engines of this shell: none while the Assistant page is not offered, since an assistant the person cannot
 * turn off must not run. Asked at every start, so nothing is assembled or loaded before the page is listed.
 */
export function kitAiEngines(offered: boolean = assistantPageOffered()): AiShellEngines<KitAiSchema> {
  if (!offered) return NO_ENGINES
  return assembleAiEngines<KitAiSchema>({ os: Platform.OS, loadNative: () => loadAppleAiNative(), hub: AI_HUB_SEAM, log: aiLog })
}

function createKitAiShell(): AiShell<KitAiSchema> {
  return createAiShell<KitAiSchema>({
    loadEngines: () => kitAiEngines(),
    consentStore: assistantConsentStore,
    settings: createAssistantSettingsPort(asyncKvStore),
    validate: AI_HUB_SEAM.validate,
    now: () => Date.now(),
    log: aiLog,
    timers: realTimers,
    nativeModals: Platform.OS !== 'web',
  })
}

let owner: AiShell<KitAiSchema> | null = null

/** The one owner of this shell. */
export function kitAiShell(): AiShell<KitAiSchema> {
  owner ??= createKitAiShell()
  return owner
}

/** A page of the shell's own stack, drawn over a framed app: nothing has to step aside. An app that is hidden opens nothing. */
function openAssistantSettings(shown: boolean): void {
  const offered = assistantPageOffered()
  // i18n-ok: a diagnostic log line, never shown to a person
  aiLog('ai-shell event=open-settings', { event: 'open-settings', offered, shown })
  if (offered && shown) router.push(pageHref({ kind: 'app', id: 'assistant' }))
}

/** What the tree knows of the hub connection, as `aiHubLinkOf` reads it. */
export interface AiHubLinkFacts {
  readonly offered: boolean
  readonly state: ConnState | null
  readonly client: unknown
  readonly person: string | null
}

/**
 * What the hub engine is told. Nothing while the Assistant page is not offered: an engine that knows no client can
 * call no hub, whatever else goes wrong.
 */
export function aiHubLinkOf(facts: AiHubLinkFacts): AiHubLinkState {
  const client = facts.client
  if (!facts.offered || !isAiHubClient(client)) return NO_AI_HUB_LINK
  return { client, connected: facts.state === 'connected', person: facts.person }
}

/**
 * Tells the owner who is signed in on which hub; `null` until both are known. Every mounted hook, the consent host
 * and the Assistant page call it with the same answer. The hub engine is told the connection at the same moment.
 */
export function useKitAiPerson(shell: AiShell<KitAiSchema> = kitAiShell()): string | null {
  const { server, token } = useServer()
  const { data: me } = useMe()
  const serverId = server?.id ?? null
  const userId = me?.id ?? null
  const person = serverId !== null && userId !== null ? assistantPerson({ serverId, userId }) : null
  useEffect(() => shell.setPerson(person), [shell, person])
  const connection = useOptionalConnection()
  const state = connection?.state ?? null
  // Read at every render, and the state moves one: the controller swaps its system without a render of its own.
  const system = useLiveSystem(connection?.controller)
  const client: unknown = system?.trpcClient ?? null
  const serverUrl = system?.serverUrl ?? server?.serverUrl ?? null
  // Before the link: an engine told of a hub can already be asked for a chat. A renewed token changes only this.
  useEffect(() => {
    if (!assistantPageOffered() || !isAiHubClient(client) || serverUrl === null) return undefined
    return aiHubAccess.hold({ client, serverUrl, token })
  }, [client, serverUrl, token])
  useEffect(() => aiHubLink.set(aiHubLinkOf({ offered: assistantPageOffered(), state, client, person })), [state, client, person])
  return person
}

export function useKitAiRevision(shell: AiShell<KitAiSchema> = kitAiShell()): number {
  return useSyncExternalStore(shell.subscribe, shell.revision, shell.revision)
}

const UNKNOWN: AiAvailability = { state: 'unknown' }
const notMounted = <T>(): AiRun<T> => ({ result: Promise.resolve<AiDone<T> | AiFailure>({ status: 'cancelled' }), cancel: () => undefined })

/** The app handle of one hook instance: attached by its mount effect, inert before and after. */
interface KitAiFrame extends Omit<KitAi<KitAiSchema>, 'revision' | 'openSettings' | 'chatChoices'> {
  chatChoices(requirement: AiChatRequirement): readonly AiAbilityChoiceFacts[]
  mount(): () => void
  setActive(active: boolean): void
}

function createKitAiFrame(shell: AiShell<KitAiSchema>, appId: string | null): KitAiFrame {
  let app: AiShellApp<KitAiSchema> | null = null
  let active = true
  return {
    mount() {
      const mine = shell.attach(appId)
      mine.setActive(active)
      app = mine
      shell.start()
      return () => {
        mine.detach()
        if (app === mine) app = null
      }
    },
    setActive(next) {
      active = next
      app?.setActive(next)
    },
    availability: (requirement) => app?.availability(requirement) ?? UNKNOWN,
    chatChoices: (requirement) => app?.chatChoices(requirement) ?? [],
    requestConsent: async (requirement) => (app === null ? 'declined' : app.requestConsent(requirement)),
    generate: (input) => app?.generate(input) ?? notMounted(),
    structured: (input) => app?.structured(input) ?? notMounted(),
    stream: (input) => app?.stream(input) ?? notMounted(),
    translate: (input) => app?.translate(input) ?? notMounted(),
    chat: (input) => app?.chat(input) ?? notMounted(),
  }
}

/** The shell's assistant for a plugin app. Apps detect it with `typeof kit.useKitAi === 'function'`. */
export function useKitAi(): KitAi<KitAiSchema> {
  const shell = kitAiShell()
  // A frame draws one app for as long as it is mounted.
  const { appId } = useContext(KitFrameContext)
  const active = useKitFrameActive()
  const shownRef = useFrameShown()
  const [frame] = useState(() => createKitAiFrame(shell, appId))
  useKitAiPerson(shell)
  useEffect(() => frame.mount(), [frame])
  useEffect(() => frame.setActive(active), [frame, active])
  const revision = useKitAiRevision(shell)
  // The shell's host may stop the assistant under a hook that stays mounted; a stop raises the revision, and a
  // hook that is still here starts it again (a no-op while it runs). Never from `availability`: that is a render.
  useEffect(() => shell.start(), [shell, revision])
  const { t } = useTranslation()
  const device = useAssistantDeviceWord()
  const deviceLabel = t('v2.assistant.chatChoiceDevice', { device })
  const chatChoices = useCallback(
    (requirement: AiChatRequirement): readonly AiAbilityChoices[] =>
      frame.chatChoices(requirement).map(({ ability, choices, seeing }) => ({
        ability,
        seeing,
        choices: choices.map((choice) => ({ ...choice, label: choice.label ?? deviceLabel })),
      })),
    [frame, deviceLabel],
  )
  return useMemo(
    () => ({
      availability: frame.availability,
      revision,
      requestConsent: frame.requestConsent,
      generate: frame.generate,
      structured: frame.structured,
      stream: frame.stream,
      translate: frame.translate,
      chat: frame.chat,
      chatChoices,
      openSettings: () => openAssistantSettings(shownRef.current),
    }),
    [frame, revision, shownRef, chatChoices],
  )
}
