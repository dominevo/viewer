/** The search of `LogView`'s plain mode: the matches, the one the person is on, and the steps between them. */
import { useDeferredValue, useMemo, useState } from 'react'
import { findMatches, matchFrom, matchPosition, stepMatch, type PlainLogLine, type PlainLogMatch } from './log-plain-model.js'

export interface PlainLogSearch {
  readonly query: string
  readonly searching: boolean
  readonly matches: readonly PlainLogMatch[]
  /** Which of `matches` the person is on; -1 with none. */
  readonly position: number
  readonly current: PlainLogMatch | undefined
  /** `fromLine`: the line the person is looking at, where the search starts. */
  readonly search: (query: string, fromLine: number) => void
  readonly step: (step: 1 | -1) => void
}

interface SearchState {
  readonly query: string
  readonly fromLine: number
  /** Set by the first step; until then the match is the first one from `fromLine`. */
  readonly held: PlainLogMatch | undefined
}

export function usePlainLogSearch(lines: readonly PlainLogLine[]): PlainLogSearch {
  const [state, setState] = useState<SearchState>({ query: '', fromLine: 0, held: undefined })
  // The field answers at once; a large file is searched when typing leaves room for it.
  const query = useDeferredValue(state.query)
  const matches = useMemo(() => findMatches(lines, query), [lines, query])
  const held = state.held === undefined ? -1 : matchPosition(matches, state.held)
  const position = held === -1 ? matchFrom(matches, state.fromLine) : held
  return {
    query: state.query,
    searching: state.query !== '',
    matches,
    position,
    current: matches[position],
    search: (next, fromLine) => setState((s) => ({ query: next, fromLine: s.query === '' ? fromLine : s.fromLine, held: undefined })),
    step: (by) => setState((s) => ({ ...s, held: matches[stepMatch(matches, position, by)] })),
  }
}
