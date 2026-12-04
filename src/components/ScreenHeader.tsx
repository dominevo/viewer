import React from 'react'
import { View, Text, StyleSheet, type ViewInstance } from 'react-native'
import { BlurView } from 'expo-blur'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { ChevronLeft, type LucideIcon } from '../lib/icons.js'
import { GlassButton } from './ui/GlassButton.js'
import { GlassGroup } from './ui/GlassSurface.js'
import { useScreenTopInset } from '../navigation/shell-top-inset.js'
import { frameDrawsInnerBar } from '../shell/viewer-app.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import {
  HEADER_ACTION_GAP,
  HEADER_BUTTON_SIZE,
  HEADER_PADDING_BOTTOM,
  HEADER_PADDING_TOP,
  HEADER_PADDING_X,
  HEADER_SLOT_GAP,
  HEADER_SUBTITLE,
  HEADER_TITLE,
} from './screen-header-metrics.js'

/** One glass action button on the right of the header. */
export interface HeaderAction {
  readonly id: string
  readonly icon: LucideIcon
  /** Accessible name — the action, never the state. */
  readonly label: string
  readonly onPress: () => void
  readonly active?: boolean
  readonly disabled?: boolean
  readonly testID?: string
  /** Receives the button's box, for a menu that anchors to it (`measureInWindow`). */
  readonly anchorRef?: React.Ref<ViewInstance>
  /**
   * Draw the label beside the icon — a glass PILL instead of a disc. For a
   * page's ONE primary action ("+ Person"); everything else stays an icon,
   * usually behind the page's `⋯` menu (`HeaderOverflowMenu`). Only where a row draws the
   * cluster itself (the Library filter bar): the shell's inner bar draws every action as an icon.
   */
  readonly showLabel?: boolean
  /**
   * A small dot on the icon: the control's state is narrowed away from its default (a filter is
   * on) and the closed button must say so. Drawn by the shell's top bar.
   */
  readonly badge?: boolean
  readonly badgeTestID?: string
}

interface ScreenHeaderProps {
  /** App-bar title (fills the available width between the slots). Optional: the
   *  tab nav already names the active section, so list screens omit it — the bar
   *  then just provides the safe-area inset + any left/right actions. */
  readonly title?: string
  /** A second, quieter line under the title (a count, a camera name). */
  readonly subtitle?: string
  /** Glass action buttons after the title — the ONLY way a screen adds buttons here. */
  readonly actions?: readonly HeaderAction[]
  /** Non-button content after the actions (a text label, a status). */
  readonly right?: React.ReactNode
  /**
   * Back, when it is NOT just "go back": the shell's frame already draws Back on an inner screen
   * and goes back (or to the owning root from a cold link). On a route the frame does not cover
   * this renders the glass back button that calls it.
   */
  readonly onBack?: () => void
  /** Draw a bottom hairline. Only where the page draws its own header (not under the frame). */
  readonly bordered?: boolean
  /**
   * Spend the top safe-area inset (default). `false` for a header drawn BELOW
   * something that already spent it (the Library's scope bar), so the notch is
   * cleared once, not twice. Only where the page draws its own header (not under the frame).
   */
  readonly inset?: boolean
}

const pillStyles = StyleSheet.create({
  content: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.lg },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
})

/**
 * The glass action buttons of a header — discs, and a pill for a labelled
 * (`showLabel`) primary action. Exported so a header row that is not a
 * `ScreenHeader` (the Library filter bar's right end) draws the SAME buttons
 * rather than a look-alike; `size` is the only thing such a row changes.
 */
export function HeaderActionCluster({
  actions,
  size = HEADER_BUTTON_SIZE,
}: {
  readonly actions: readonly HeaderAction[]
  readonly size?: number
}): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <GlassGroup style={{ flexDirection: 'row', alignItems: 'center', gap: HEADER_ACTION_GAP }}>
      {actions.map((a) => (
        <View key={a.id} ref={a.anchorRef} collapsable={false}>
          {a.showLabel === true ? (
            <GlassButton
              label={a.label}
              onPress={a.onPress}
              active={a.active}
              disabled={a.disabled}
              shape="pill"
              style={{ height: size }}
              contentStyle={[pillStyles.content, { height: size }]}
              testID={a.testID}
            >
              <a.icon size={Math.round(size * 0.42)} color={colors.foreground} />
              <Text style={[pillStyles.label, { color: colors.foreground }]} numberOfLines={1}>
                {a.label}
              </Text>
            </GlassButton>
          ) : (
            <GlassButton
              icon={a.icon}
              label={a.label}
              onPress={a.onPress}
              active={a.active}
              disabled={a.disabled}
              size={size}
              testID={a.testID}
            />
          )}
        </View>
      ))}
    </GlassGroup>
  )
}

/** THE back button: the glass chevron at a header's start — the app bar's,
 *  and the floating one over a grid wall. One call so the size and the label
 *  cannot drift between the three places that draw it. */
export function HeaderBackButton({
  onPress,
  testID,
  size = HEADER_BUTTON_SIZE,
}: {
  readonly onPress: () => void
  readonly testID?: string
  /** Smaller than a header's button where it sits in a thin strip. */
  readonly size?: number
}) {
  const { t } = useTranslation()
  return <GlassButton icon={ChevronLeft} label={t('common.back')} onPress={onPress} size={size} testID={testID} />
}

/** The single place srcV2 applies the top safe-area inset, and THE header of
 *  every screen: a frosted app-bar (iOS/Android real blur, web backdrop-filter)
 *  with a glass back button, one title style and glass action buttons, all
 *  sized by `screen-header-metrics.ts`. Screens compose this instead of reading
 *  insets or drawing their own back/action buttons. */
export function ScreenHeader({ title, subtitle, actions, right, onBack, bordered = false, inset = true }: ScreenHeaderProps) {
  const topInset = useScreenTopInset()
  const pathname = usePathname()
  // Where the frame draws an inner bar (planning#915), this header only DECLARES into it: the
  // frame owns the chrome and the Back. Elsewhere (a picture, media, a plugin) it draws as ever.
  const framed = frameDrawsInnerBar(pathname)
  useShellHeader({ title, subtitle, back: onBack, actions, right }, framed)
  const { colors, mode } = useTheme()
  const { t } = useTranslation()
  if (framed) return null
  const leftSlot = onBack ? <HeaderBackButton onPress={onBack} testID="header-back" /> : null

  return (
    <BlurView
      tint={mode === 'dark' ? 'dark' : 'light'}
      intensity={50}
      style={{
        borderBottomWidth: bordered ? StyleSheet.hairlineWidth : 0,
        borderBottomColor: colors.border,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: HEADER_SLOT_GAP,
          paddingHorizontal: HEADER_PADDING_X,
          paddingTop: (inset ? topInset : 0) + HEADER_PADDING_TOP,
          paddingBottom: HEADER_PADDING_BOTTOM,
          // Translucent tint over the blur — frosted look, legible everywhere
          // (incl. web/Android where the blur may render faint).
          backgroundColor: colors.background + 'a6',
        }}
      >
        {leftSlot}
        {/* Render the title line ONLY when there's a title — an empty <Text>
            still reserves a ~24px line, which read as extra/"double" space on
            the title-less list screens. A flex spacer keeps `right` aligned. */}
        {title ? (
          <View style={{ flex: 1 }}>
            <Text style={[HEADER_TITLE, { color: colors.foreground }]} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={[HEADER_SUBTITLE, { color: colors.foregroundSubtle }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {actions && actions.length > 0 ? <HeaderActionCluster actions={actions} /> : null}
        {right}
      </View>
    </BlurView>
  )
}
