/** CodeBlock — monospace JSON or text in a card: scrolls sideways (no wrapping), selectable, with a copy button. A non-string value is pretty-printed JSON. */
import React, { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useTranslation } from 'react-i18next'
import { Check, Copy } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { codeText } from './code-block-model.js'
import { mono } from './mono-font.js'

export interface CodeBlockProps {
  /** Text as is, or any value to show as JSON. */
  readonly code: unknown
  readonly copyable?: boolean
  readonly maxHeight?: number
  readonly testID?: string
}

const COPIED_MS = 1500

export function CodeBlock({ code, copyable = true, maxHeight, testID }: CodeBlockProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
  const text = codeText(code)
  const copy = (): void => {
    void Clipboard.setStringAsync(text).then(() => {
      setCopied(true)
      timer.current = setTimeout(() => setCopied(false), COPIED_MS)
    })
  }
  const copyLabel = copied ? t('v2.kit.code.copied', { defaultValue: 'Copied' }) : t('v2.kit.code.copy', { defaultValue: 'Copy' })
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: colors.background, borderColor: colors.border }]}>
      <ScrollView style={maxHeight !== undefined ? { maxHeight } : undefined} nestedScrollEnabled>
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.code}>
          <Text selectable style={[styles.text, mono(), { color: colors.foreground }]}>{text}</Text>
        </ScrollView>
      </ScrollView>
      {copyable ? (
        <Pressable accessibilityRole="button" accessibilityLabel={copyLabel} onPress={copy} hitSlop={SPACING.md} style={[styles.copy, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {copied ? <Check size={14} color={colors.success} /> : <Copy size={14} color={colors.foregroundMuted} />}
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth },
  code: { padding: SPACING.lg, paddingRight: SPACING['3xl'] + SPACING.lg },
  text: { fontSize: TYPOGRAPHY.size.sm },
  copy: { position: 'absolute', top: SPACING.md, right: SPACING.md, padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth },
})
