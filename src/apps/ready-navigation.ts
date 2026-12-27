/**
 * ready-navigation — where a framed app is sent when it says `ready`.
 *
 * A handoff signs the frame in at the admin root, and the admin then redirects
 * `/` to the last page it showed (a remount that announces `ready` AGAIN, with
 * that page's path). So an addon page is reached by a navigate on EVERY `ready`
 * of a load until the page reports being at the target, bounded by
 * `MAX_ATTEMPTS`. A `web` entry and an iframe (the browser session is shared, the
 * URL already names the page) never need it. A path a search result asked for
 * belongs to the app itself and is more specific than the page root, so it wins
 * and spends the page navigation. The page the person left (planning#1685) takes the place of the page root:
 * the handoff already named it, so the navigate is only for a hub that landed the frame somewhere else.
 *
 * The admin announces `ready` a second time right after the first `hello`, however it is framed, and loses the navigate
 * it got in between. So a link is sent again on a `ready` from the page it was sent from, until the page moves.
 */
import type { AdminFramePlan, FrameTarget } from './admin-frame.js'
import { isSamePage } from './place-model.js'

export interface ReadyInput {
  readonly planKind: AdminFramePlan['kind'] | null
  readonly target: FrameTarget | null
  /** The path a search result asked for, still unspent. */
  readonly entryPath: string | null
  /** The page the person left, while the frame has not reported it. */
  readonly remembered?: string | null
  /** The path the page reported with `ready`. */
  readonly reportedPath: string
}

export interface ReadyNavigator {
  /** A new load of the frame: the next `ready` navigates again. */
  readonly reset: () => void
  /** The path to navigate to now, or `null`. */
  readonly onReady: (input: ReadyInput) => string | null
  /** A link was sent to the page outside a `ready`. */
  readonly linkSent: (path: string) => void
  /** The page reported its path outside a `ready`. */
  readonly moved: (path: string) => void
}

/** Navigates one load may spend before it stops fighting the page's own redirect. */
export const MAX_ATTEMPTS = 3

function isAt(reported: string, page: string): boolean {
  return reported === page || reported.startsWith(`${page}/`) || reported.startsWith(`${page}?`)
}

/** A page above or beside the link's own is not the link, and neither is the same page without what its query names. */
function showsLink(reported: string, link: string): boolean {
  return reported === link || (!link.includes('?') && isSamePage(reported, link))
}

export function createReadyNavigator(): ReadyNavigator {
  let attempts = 0
  let arrived = false
  /** The more specific path a search result asked for: the retry target once the store has cleared it. */
  let asked: string | null = null
  /** The link the page was sent to, until it moves. */
  let link: { readonly path: string; readonly sends: number } | null = null
  let lastReady: string | null = null
  return {
    reset: () => {
      link = null
      lastReady = null
      attempts = 0
      arrived = false
      asked = null
    },
    onReady: ({ planKind, target, entryPath, reportedPath, remembered = null }) => {
      const sameStart = lastReady === null || reportedPath === lastReady
      lastReady = reportedPath
      if (entryPath !== null) link = { path: entryPath, sends: 1 }
      else if (link !== null && sameStart && !showsLink(reportedPath, link.path) && link.sends < MAX_ATTEMPTS) {
        link = { ...link, sends: link.sends + 1 }
        return link.path
      }
      const wanted = planKind === 'webview-handoff' ? (remembered ?? target?.openAfterHandoff ?? null) : null
      if (wanted === null) return entryPath
      if (asked === null && remembered !== null ? isSamePage(reportedPath, remembered) : isAt(reportedPath, asked ?? wanted)) arrived = true
      if (entryPath !== null) asked = entryPath
      if (arrived && entryPath === null) return null
      if (entryPath === null && attempts >= MAX_ATTEMPTS) return null
      attempts += 1
      return entryPath ?? asked ?? wanted
    },
    linkSent: (path) => {
      link = { path, sends: 1 }
    },
    moved: (path) => {
      if (path !== lastReady) link = null
    },
  }
}

/**
 * A `session-cookie` web app on a handoff frame: the handoff was minted with the app's page as `next`,
 * so the landing navigates itself and the app issues NO second navigation after `ready`. The page speaks
 * no bridge, so `ready` only marks the frame loaded.
 */
export function landingNavigatesItself(planKind: AdminFramePlan['kind'] | null, target: FrameTarget | null): boolean {
  return planKind === 'webview-handoff' && (target?.loadAfterHandoff ?? null) !== null
}
