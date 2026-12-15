/**
 * KitRichText — a notification body drawn as `Text`: a safe subset of HTML and/or markdown
 * (`kit-rich-text-model.ts`). Nothing is injected as markup, on any platform: the parser yields
 * runs and this draws them, colours from the theme. A link opens through the viewer's own link
 * opener (`Linking`), and only for http, https, mailto and tel addresses.
 */
import React, { useMemo } from 'react'
import { Linking, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native'

import { mono } from '../components/ui/mono-font.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { parseKitRichText, type KitRichRun } from './kit-rich-text-model.js'

export interface KitRichTextProps {
  /** The body: plain text, the HTML subset, markdown, or a mix. */
  readonly text: string
  /** Text size; default `TYPOGRAPHY.size.md`. */
  readonly size?: number
  /** Draw in the muted foreground instead of the strong one. */
  readonly muted?: boolean
  /** Cut each paragraph and each list item at this many lines (it is not a limit on the whole body); absent = no cut. */
  readonly numberOfLines?: number
  readonly selectable?: boolean
  /** Called instead of opening the link, with its address. */
  readonly onLinkPress?: (href: string) => void
  readonly testID?: string
}

function openLink(href: string): void {
  Linking.openURL(href).catch(() => undefined)
}

function Runs({ runs, base, link, linkPress }: {
  readonly runs: readonly KitRichRun[]
  readonly base: StyleProp<TextStyle>
  readonly link: string
  readonly linkPress: (href: string) => void
}): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <>
      {runs.map((run, index) => {
        const style: TextStyle = {
          ...(run.bold ? { fontWeight: TYPOGRAPHY.weight.bold } : {}),
          ...(run.italic ? { fontStyle: 'italic' as const } : {}),
          ...(run.underline ? { textDecorationLine: 'underline' as const } : {}),
          ...(run.code ? { ...mono(), backgroundColor: colors.surfaceHover } : {}),
          ...(run.href !== null ? { color: link } : {}),
        }
        const href = run.href
        return (
          <Text
            key={index}
            style={[base, style]}
            {...(href !== null ? { onPress: () => linkPress(href), accessibilityRole: 'link' as const } : {})}
          >
            {run.text}
          </Text>
        )
      })}
    </>
  )
}

export function KitRichText({ text, size = TYPOGRAPHY.size.md, muted = false, numberOfLines, selectable = false, onLinkPress, testID }: KitRichTextProps): React.JSX.Element {
  const { colors } = useTheme()
  const blocks = useMemo(() => parseKitRichText(text), [text])
  const base: TextStyle = { color: muted ? colors.foregroundMuted : colors.foreground, fontSize: size, lineHeight: Math.round(size * 1.4) }
  const linkPress = onLinkPress ?? openLink
  const lines = numberOfLines === undefined ? {} : { numberOfLines }
  return (
    <View testID={testID} style={styles.column}>
      {blocks.map((block, index) =>
        block.kind === 'paragraph' ? (
          <Text key={index} selectable={selectable} style={base} {...lines}>
            <Runs runs={block.runs} base={base} link={colors.primary} linkPress={linkPress} />
          </Text>
        ) : (
          <View key={index} style={styles.column}>
            {block.items.map((item, at) => (
              <View key={at} style={styles.item}>
                <Text style={base}>{block.ordered ? `${at + 1}.` : '•'}</Text>
                <Text selectable={selectable} style={[base, styles.itemText]} {...lines}>
                  <Runs runs={item} base={base} link={colors.primary} linkPress={linkPress} />
                </Text>
              </View>
            ))}
          </View>
        ),
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  column: { gap: SPACING.sm },
  item: { flexDirection: 'row', gap: SPACING.sm },
  itemText: { flex: 1 },
})
