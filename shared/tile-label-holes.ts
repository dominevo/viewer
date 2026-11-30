/**
 * tile-label-holes — which injected label carries which `{{hole}}`.
 *
 * Shared by BOTH sides of the wall's word bridge: the app (`src/grid-embed/
 * tile-labels`) leaves exactly these holes open when it translates, and the
 * page (`embed/src/embed/tile-labels`) fills exactly these. One list, so a
 * hole cannot be opened on one side and never filled on the other.
 */
export const TILE_LABEL_HOLES: Readonly<Record<string, readonly string[]>> = {
  lastRing: ['time'],
  stationaryFor: ['min'],
  diagShed: ['reason'],
  diagCounts: ['saw', 'kept'],
  diagHidden: ['hidden'],
  diagOffTopic: ['offTopic'],
}
