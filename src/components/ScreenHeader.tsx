import React from 'react'
import { View, Text, StyleSheet, type ViewInstance } from 'react-native'
import { BlurView } from 'expo-blur'
import { usePathname } from 'expo-router'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import type { LucideIcon } from '../lib/icons.js'
import { GlassButton } from './ui/GlassButton.js'
import { GlassGroup } from './ui/GlassSurface.js'
import { useScreenTopInset } from '../navigation/shell-top-inset.js'
import { frameDrawsInnerBar } from '../shell/viewer-app.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import { ShellBackButton } from '../shell/ShellBackButton.js'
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
   * A small dot on the icon: the control's state is narrowed away from its default (a filter is
   * on) and the closed button must say so. Drawn by the shell's top bar.
   */
  readonly badge?: boolean
  readonly badgeTestID?: string
  /** A short text beside the icon (the date a picker is set to). Drawn by the shell's top bar. */
  readonly caption?: string
  /**
   * Which action stays in a bar that runs out of room (higher stays; default 0). The ones that
   * do not fit go behind `⋯` (`shell/bar-fit.ts`).
   */
  readonly priority?: number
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
   * the bar this draws wears the ‹ chevron that calls it.
   */
  readonly onBack?: () => void
  /** Draw a bottom hairline. Only where this draws its own bar (not under the frame). */
  readonly bordered?: boolean
}

/**
 * The glass action buttons of a header — discs. Exported so a header row that is not a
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
            <GlassButton
              icon={a.icon}
              label={a.label}
              onPress={a.onPress}
              active={a.active}
              disabled={a.disabled}
              size={size}
              testID={a.testID}
            />
        </View>
      ))}
    </GlassGroup>
  )
}

/**
 * A screen's header, DECLARED. On a route the shell frame covers (`frameDrawsInnerBar`) this only
 * claims the title, actions and Back into the frame's one top bar and draws nothing. It draws a
 * bar of its own only where no frame bar exists: a media page, a modal (the web grid builder),
 * a plugin inside its strip. Screens compose this instead of reading insets or drawing a
 * back/action row of their own (`no-screen-drawn-header.spec.ts`).
 */
export function ScreenHeader({ title, subtitle, actions, right, onBack, bordered = false }: ScreenHeaderProps) {
  const topInset = useScreenTopInset()
  const pathname = usePathname()
  // Where the frame draws an inner bar (planning#915), this header only DECLARES into it: the
  // frame owns the chrome and the Back. Elsewhere (a picture, media, a plugin) it draws as ever.
  const framed = frameDrawsInnerBar(pathname)
  useShellHeader({ title, subtitle, back: onBack, actions, right }, framed)
  const { colors, mode } = useTheme()
  if (framed) return null
  const leftSlot = onBack ? <ShellBackButton onPress={onBack} testID="header-back" /> : null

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
          paddingTop: topInset + HEADER_PADDING_TOP,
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
