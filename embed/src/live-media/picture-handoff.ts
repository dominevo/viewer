/**
 * picture-handoff: who draws the camera while a host can draw its live picture (planning#1794). The host draws what is
 * live; recordings, clips, talk and, for a host that cannot play it, the camera's sound are the page's own player. Between the two the picture that was there stays until the
 * other one is on the screen, and nobody is heard twice. Pure.
 */
import type { PictureDrawer } from '../../../src/live/host-picture'

/**
 * - `host`: the host's picture, under a transparent page.
 * - `to-page`: the host's picture still; the page's player is being made, unseen and unheard.
 * - `page`: the page's picture.
 * - `to-host`: the page's picture still, unheard; the host's is on its way.
 */
export type HandoffPhase = 'host' | 'to-page' | 'page' | 'to-host'

export type HandoffEvent =
  /** What is asked for needs the page's player, or no longer does. */
  | { readonly kind: 'needs-page'; readonly needs: boolean }
  /** The page's picture is on the screen, or the page has its failure to show. */
  | { readonly kind: 'page-shows' }
  /** The host's picture moves, or has ended and is to be shown as that. */
  | { readonly kind: 'host-shows' }

export interface HandoffView {
  /** Who is asked to draw. */
  readonly by: PictureDrawer
  /** The page's player exists. */
  readonly hasPagePlayer: boolean
  /** The page draws nothing of its own, and everything over the picture lets it through. */
  readonly isTransparent: boolean
  /** What the page plays may be heard, if the person wants to hear. */
  readonly isPageHeard: boolean
  /** What the host plays may be heard, if the person wants to hear. */
  readonly isHostHeard: boolean
}

const VIEWS: Readonly<Record<HandoffPhase, HandoffView>> = {
  host: { by: 'host', hasPagePlayer: false, isTransparent: true, isPageHeard: false, isHostHeard: true },
  'to-page': { by: 'page', hasPagePlayer: true, isTransparent: true, isPageHeard: false, isHostHeard: false },
  page: { by: 'page', hasPagePlayer: true, isTransparent: false, isPageHeard: true, isHostHeard: false },
  'to-host': { by: 'host', hasPagePlayer: true, isTransparent: false, isPageHeard: false, isHostHeard: true },
}

export const handoffView = (phase: HandoffPhase): HandoffView => VIEWS[phase]

export function handoff(phase: HandoffPhase, event: HandoffEvent): HandoffPhase {
  switch (event.kind) {
    case 'needs-page':
      if (event.needs) {
        if (phase === 'host') return 'to-page'
        return phase === 'to-host' ? 'page' : phase
      }
      // The host has not let go yet: its picture is there.
      if (phase === 'to-page') return 'host'
      return phase === 'page' ? 'to-host' : phase
    case 'page-shows':
      return phase === 'to-page' ? 'page' : phase
    case 'host-shows':
      return phase === 'to-host' ? 'host' : phase
  }
}
