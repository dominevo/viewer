/** An event source on its page (planning#1422): the last event it fired, and every event it can fire, under the part of it that fires each. */
import { EventsSchema, type DeclaredEvent } from './kind-status.js'
import { kindRow, type KindContext, type KindGroup, type KindPart } from './kind-view.js'

type Source = NonNullable<DeclaredEvent['source']>

/** Two parts of one device may share a token: only the pair names an event. */
const keyOf = (id: string, source: string | undefined): string => `${source ?? ''}:${id}`

function groupsOf(events: readonly DeclaredEvent[], fired: { readonly key: string; readonly at: number } | null, word: KindContext['word']): readonly KindGroup[] {
  const sources = [...new Map(events.flatMap((e): readonly (readonly [string, Source])[] => (e.source === undefined ? [] : [[e.source.id, e.source]]))).values()]
  const rows = (of: readonly DeclaredEvent[], name: (e: DeclaredEvent) => string) => of.map((e) => kindRow(keyOf(e.id, e.source?.id), name(e), '', fired?.key === keyOf(e.id, e.source?.id) ? fired.at : null))
  const title = word('v2.devicePage.events.title')
  if (sources.length < 2) return events.length === 0 ? [] : [{ key: 'events', title, rows: rows(events, nameOf) }]
  const loose = events.filter((e) => e.source === undefined)
  return [
    ...sources.map((s): KindGroup => ({ key: `source-${s.id}`, title: s.label, rows: rows(events.filter((e) => e.source?.id === s.id), (e) => e.label) })),
    ...(loose.length === 0 ? [] : [{ key: 'events', title, rows: rows(loose, nameOf) }]),
  ]
}

const nameOf = (event: DeclaredEvent): string => (event.source === undefined ? event.label : `${event.source.label} · ${event.label}`)

export function eventsView(status: unknown, { word, language }: KindContext): KindPart | undefined {
  const parsed = EventsSchema.safeParse(status)
  if (!parsed.success) return undefined
  const { eventTypes, vocabulary, lastEvent, eventCountSinceStart: count } = parsed.data
  // A status older than the vocabulary has only its tokens.
  const events: readonly DeclaredEvent[] = vocabulary.length > 0 ? vocabulary : eventTypes.map((id) => ({ id, label: id }))
  const fired = lastEvent === null ? null : { key: keyOf(lastEvent.eventType, lastEvent.sourceId), at: lastEvent.timestamp }
  const known = fired === null ? undefined : events.find((e) => keyOf(e.id, e.source?.id) === fired.key)
  return {
    headline: lastEvent === null ? word('v2.devicePage.events.none') : known === undefined ? lastEvent.eventType : nameOf(known),
    since: fired === null ? null : { at: fired.at, kind: 'changed' },
    groups: [
      ...groupsOf(events, fired, word),
      { key: 'count', title: word('v2.devicePage.values'), rows: [kindRow('count', word('v2.devicePage.events.count'), count === null ? null : new Intl.NumberFormat(language).format(count))] },
    ],
  }
}
