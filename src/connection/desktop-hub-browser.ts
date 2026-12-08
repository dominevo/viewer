/**
 * Hub discovery inside the desktop shell: the page cannot browse mDNS, the shell can
 * (`browseHubs` on the bridge). This adapts that one-shot answer to the `HubBrowser`
 * seam, so the SAME list and manual-address UI render. Pure: no React, no native module.
 *
 * The answer is untrusted wire data and is narrowed, never cast. A suggestion is
 * turned into the service the model already knows how to read (`parseHubService`).
 * "None found" is only an answer the shell GAVE; a failed or unreadable answer is an
 * error, never an empty list.
 */
import type { HubBrowser, MdnsService } from './hub-discovery-model.js'
import { HUB_MDNS_ROLE, HUB_MDNS_TXT_KEYS } from './hub-discovery-model.js'

export type ShellBrowseAnswer =
  | { readonly status: 'found'; readonly hubs: readonly ShellHubSuggestion[] }
  | { readonly status: 'none' }
  | { readonly status: 'error'; readonly message: string }

export interface ShellHubSuggestion {
  readonly url: string
  readonly label: string
  readonly hubId: string | null
  readonly version: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseSuggestion(value: unknown): ShellHubSuggestion | null {
  if (!isRecord(value)) return null
  const url = value['url']
  if (typeof url !== 'string') return null
  const label = value['label']
  const hubId = value['hubId']
  const version = value['version']
  return {
    url,
    label: typeof label === 'string' ? label : '',
    hubId: typeof hubId === 'string' ? hubId : null,
    version: typeof version === 'string' ? version : null,
  }
}

/** Narrows the shell's answer; anything unreadable is an `error`. */
export function parseBrowseAnswer(value: unknown): ShellBrowseAnswer {
  if (isRecord(value)) {
    if (value['status'] === 'none') return { status: 'none' }
    if (value['status'] === 'error') {
      return { status: 'error', message: typeof value['message'] === 'string' ? value['message'] : '' }
    }
    if (value['status'] === 'found' && Array.isArray(value['hubs'])) {
      const hubs: ShellHubSuggestion[] = []
      for (const raw of value['hubs']) {
        const parsed = parseSuggestion(raw)
        if (parsed !== null) hubs.push(parsed)
      }
      return { status: 'found', hubs }
    }
  }
  return { status: 'error', message: 'unreadable' }
}

/** The service the model reads for one suggestion; null when its address is not a URL. */
export function suggestionToService(hub: ShellHubSuggestion): MdnsService | null {
  let parsed: URL
  try {
    parsed = new URL(hub.url)
  } catch {
    return null
  }
  const port = parsed.port === '' ? 443 : Number(parsed.port)
  const txt: Record<string, string> = {
    [HUB_MDNS_TXT_KEYS.role]: HUB_MDNS_ROLE,
    [HUB_MDNS_TXT_KEYS.url]: parsed.origin,
  }
  if (hub.hubId !== null) txt[HUB_MDNS_TXT_KEYS.hubId] = hub.hubId
  if (hub.version !== null) txt[HUB_MDNS_TXT_KEYS.version] = hub.version
  return { name: hub.label, host: parsed.hostname, port, addresses: [], txt }
}

/** A browser over the shell's `browseHubs`; it ends itself when the shell answers. */
export function createShellHubBrowser(browseHubs: () => Promise<unknown>): HubBrowser {
  let stopped = false
  return {
    start: ({ onService, onError, onDone }) => {
      browseHubs().then(
        (raw) => {
          if (stopped) return
          const answer = parseBrowseAnswer(raw)
          if (answer.status === 'error') {
            onError(new Error(answer.message))
            return
          }
          if (answer.status === 'found') {
            for (const hub of answer.hubs) {
              const service = suggestionToService(hub)
              if (service !== null) onService(service)
            }
          }
          onDone?.()
        },
        (err: unknown) => {
          if (!stopped) onError(err instanceof Error ? err : new Error(String(err)))
        },
      )
    },
    stop: () => {
      stopped = true
    },
  }
}

/** The browser factory for the bridge, or null when this shell cannot browse (plain web keeps no browse). */
export function desktopHubBrowserFactory(bridge: object | null): (() => HubBrowser) | null {
  if (bridge === null) return null
  const fn: unknown = Reflect.get(bridge, 'browseHubs')
  if (typeof fn !== 'function') return null
  return () => createShellHubBrowser(() => Promise.resolve(Reflect.apply(fn, bridge, [])))
}
