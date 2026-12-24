/**
 * kit-ai-hub-link — what the hub engine knows about the connection (planning#1520): the hub's client, whether it is
 * connected, and who is signed in. The engine is a module value and the connection lives in the React tree, so the
 * tree tells this store (`useKitAiHubLink` in `kit-ai.ts`) and the engine reads it.
 *
 * It holds a reference and two facts. Setting it calls nothing: no hub call is made here or because of it.
 */

/** The hub's cap client as the typed helpers of `data/cap-query.ts` take it. */
export type AiHubClient = Record<string, unknown>

/** The tRPC client is an object OR a callable proxy; anything else is not a client. */
export function isAiHubClient(value: unknown): value is AiHubClient {
  return (typeof value === 'object' || typeof value === 'function') && value !== null
}

export interface AiHubLinkState {
  /** `null`: there is no connection to a hub. */
  readonly client: AiHubClient | null
  readonly connected: boolean
  /** The opaque key of hub AND user (`assistantPerson`); what the hub answers depends on who asks. */
  readonly person: string | null
}

export interface AiHubLink {
  current(): AiHubLinkState
  /** Called after `current()` changed. Returns the way to stop. */
  subscribe(listener: () => void): () => void
}

export interface AiHubLinkStore extends AiHubLink {
  set(next: AiHubLinkState): void
}

export const NO_AI_HUB_LINK: AiHubLinkState = { client: null, connected: false, person: null }

export const sameAiHubLink = (a: AiHubLinkState, b: AiHubLinkState): boolean =>
  a.client === b.client && a.connected === b.connected && a.person === b.person

export function createAiHubLinkStore(): AiHubLinkStore {
  let state = NO_AI_HUB_LINK
  let listeners: readonly (() => void)[] = []
  return {
    current: () => state,
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((other) => other !== listener)
      }
    },
    set(next) {
      if (sameAiHubLink(state, next)) return
      state = { client: next.client, connected: next.connected, person: next.person }
      for (const listener of listeners) {
        try {
          listener()
        } catch {
          // A listener that throws must not keep the others from hearing of the change.
        }
      }
    },
  }
}

/** The one link of this shell. */
export const aiHubLink: AiHubLinkStore = createAiHubLinkStore()
