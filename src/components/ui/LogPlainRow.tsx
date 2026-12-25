/** One row of `LogView`'s plain mode: the text as it is, with the results of the search marked in it. */
import React, { memo } from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY, withAlpha } from '../../theme/tokens.js'
import type { PlainRowMark } from './log-plain-model.js'
import { mono } from './mono-font.js'

export interface LogPlainRowProps {
  readonly text: string
  readonly marks: readonly PlainRowMark[] | undefined
  /** The match the person is on; -1 with none. */
  readonly current: number
}

/** The wash the app lays under a lit item. */
const MARK_ALPHA = 0.3
const LINE_HEIGHT = 18

function LogPlainRowBase({ text, marks = [], current }: LogPlainRowProps): React.JSX.Element {
  const { colors } = useTheme()
  const before = (i: number): string => text.slice(marks[i - 1]?.end ?? 0, marks[i]?.start ?? text.length)
  return (
    <Text selectable style={[styles.row, mono(), { color: colors.foreground }]}>
      {marks.map((mark, i) => (
        <React.Fragment key={mark.start}>
          {before(i)}
          <Text
            testID={mark.match === current ? 'log-match-current' : 'log-match'}
            style={mark.match === current ? { backgroundColor: colors.primary, color: colors.primaryForeground } : { backgroundColor: withAlpha(colors.primary, MARK_ALPHA) }}
          >
            {text.slice(mark.start, mark.end)}
          </Text>
        </React.Fragment>
      ))}
      {before(marks.length)}
    </Text>
  )
}

export const LogPlainRow = memo(LogPlainRowBase)

const styles = StyleSheet.create({
  // The height of one line also for an empty one, which has no text to give it.
  row: { fontSize: TYPOGRAPHY.size.sm, lineHeight: LINE_HEIGHT, minHeight: LINE_HEIGHT },
})
