/**
 * GlassSurface — the one glass element of the viewer.
 *
 * A capsule (or any radius) that floats over content: the tab bar, the pills
 * over a stream, the playback bar docked over video. Every glass use goes
 * through here so the fallbacks and the Reduce Transparency rule live once —
 * see `glass-mode.ts` for the decision table and why the native module is
 * probed instead of imported.
 *
 * `style` is LAYOUT (size, position, margin) and lands on the outer box; the
 * look comes from the tokens (`GLASS`, `RADIUS.pill`, `withAlpha`). Children
 * are drawn inside the clipped surface — put text/icons in `foreground` (or
 * the `*Fill` family on a `tint`), which holds >= 4.5:1 on the light wash.
 */
import React, { useMemo } from 'react'
import { Platform, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import { BlurView } from 'expo-blur'

import { useTheme } from '../../theme/theme-provider.js'
import { GLASS, RADIUS, withAlpha, type ColorTokens, type ThemeMode } from '../../theme/tokens.js'
import { hasNativeGlass, loadGlassContainer, loadGlassView, resolveGlassMode, type GlassMode } from './glass-mode.js'

/** Resolved once at import: the native view never changes for the life of the binary, and a
 *  component looked up inside render would remount its children on every pass. */
const NATIVE_GLASS_VIEW = loadGlassView()
const NATIVE_GLASS_CONTAINER = loadGlassContainer()
import { useReduceTransparency } from './use-reduce-transparency.js'

export interface GlassSurfaceProps extends Pick<ViewProps, 'testID' | 'pointerEvents' | 'onLayout'> {
  readonly children?: React.ReactNode
  /** Layout only: size, position, margins. */
  readonly style?: StyleProp<ViewStyle>
  /** Corner radius; defaults to the full pill. */
  readonly radius?: number
  /** A palette colour that washes the glass (an active state). */
  readonly tint?: string
  /** Fill the parent's box as a background layer behind sibling content. */
  readonly fill?: boolean
  /** Press feedback on iOS glass. */
  readonly interactive?: boolean
  /**
   * `bar` = the darker, more opaque wash of the tab bar (see `GLASS.bar`). `menu` = the dense glass of the anchored
   * menus and popovers (see `GLASS.menu`): its wash is a layer over the blur or the native glass on every platform, so
   * the contrast it guarantees does not depend on what the system draws, and it carries its own rim and shadow.
   */
  readonly variant?: 'floating' | 'bar' | 'menu'
  /** Padding inside the surface (kept off `style` so it never reaches the shadow box). */
  readonly contentStyle?: StyleProp<ViewStyle>
  /**
   * The soft drop shadow under blur / solid glass. Off for a small chip that
   * sits ON a picture and is repeated dozens of times in a list: a blurred
   * 18 px shadow per chip is pure overdraw there, and over an image it reads as
   * a smudge rather than lift. Undefined = on for blur / solid, OFF on native glass
   * (the tab bar and pills over a stream keep the system look); a group over a flat
   * page passes `true` to get the shadow on native glass too.
   */
  readonly shadow?: boolean
  /**
   * Lay the `bar` wash UNDER the native iOS glass too (it is already the fill
   * of the blur and solid fallbacks): the system glass is nearly clear over a
   * busy picture grid, and inside a parent that fades in from opacity 0 it may
   * not be drawn at all — the People `⋯` menu read as bare text over the faces
   * (operator, 2026-10-22). The `menu` variant always lays its wash.
   *
   * A `floating` surface gets the blur fallback's own wash (`backgroundElevated`
   * at `GLASS.tintAlpha`) and its `tint` on top, so a disc that mounts under a
   * fade still reads as a disc, active or not: the on-video mute and PiP discs
   * were drawn as bare glyphs over the picture (operator, 2026-10-23).
   */
  readonly dense?: boolean
  /**
   * No see-through: the surface is the palette tone of its variant at full
   * opacity, drawn the same way on every platform (no native glass, no blur).
   * The apps rail uses it. Menus and popovers do not (they did from 2026-11-27
   * to 2026-12-25): they are the `menu` variant.
   */
  readonly opaque?: boolean
}

export function GlassSurface({
  children,
  style,
  radius = RADIUS.pill,
  tint,
  interactive = false,
  variant = 'floating',
  fill = false,
  contentStyle,
  shadow,
  dense = false,
  opaque = false,
  testID,
  pointerEvents,
  onLayout,
}: GlassSurfaceProps): React.JSX.Element {
  const { colors, mode: theme } = useTheme()
  const reduced = useReduceTransparency()
  const glassMode = resolveGlassMode({
    os: Platform.OS,
    reduceTransparency: reduced,
    nativeGlass: hasNativeGlass(),
  })
  const NativeGlass = glassMode === 'glass' ? NATIVE_GLASS_VIEW : null
  const effective: GlassMode = opaque ? 'solid' : glassMode === 'glass' && NativeGlass == null ? 'blur' : glassMode

  const look = useMemo(() => {
    const shadowColor = theme === 'dark' ? colors.background : colors.foreground
    const menu = variant === 'menu' ? menuLook(colors, theme, effective, reduced) : null
    const dropShadow: ViewStyle =
      menu !== null
        ? { boxShadow: menu.shadow }
        : effective === 'solid' && Platform.OS === 'android'
        ? { elevation: 4 }
        : { boxShadow: `0 6px 18px ${withAlpha(shadowColor, theme === 'dark' ? 0.5 : 0.18)}` }
    const hairline = withAlpha(colors.foreground, GLASS.hairlineAlpha[theme])
    const bar = variant === 'bar' ? withAlpha(colors[GLASS.bar.tone[theme]], GLASS.bar.alpha[theme]) : null
    const fill = bar ?? withAlpha(colors.backgroundElevated, GLASS.tintAlpha[theme])
    const solid = reduced
      ? variant === 'bar'
        ? colors[GLASS.bar.tone[theme]]
        : colors.backgroundElevated
      : (bar ?? withAlpha(colors.backgroundElevated, GLASS.solidAlpha))
    const opaqueFill = variant === 'bar' ? colors[GLASS.bar.tone[theme]] : colors.backgroundElevated
    return { dropShadow, hairline, fill, solid: opaque ? opaqueFill : solid, bar, menu }
  }, [colors, theme, effective, reduced, variant, opaque])

  // `flexGrow` lets a surface given a definite box (absoluteFill behind a row of
  // controls) fill it; an auto-sized pill is unaffected.
  const clip: ViewStyle = { borderRadius: radius, overflow: 'hidden', flexGrow: 1 }
  const wash = tint ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} /> : null

  let surface: React.JSX.Element
  if (look.menu !== null) {
    const layers = (
      <>
        <View testID="menu-glass-wash" pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: look.menu.wash }]} />
        {wash}
        <View style={contentStyle}>{children}</View>
      </>
    )
    surface =
      effective === 'glass' && NativeGlass ? (
        <NativeGlass glassEffectStyle="regular" colorScheme={theme} isInteractive={interactive} style={clip}>
          {layers}
        </NativeGlass>
      ) : effective === 'blur' && Platform.OS === 'web' ? (
        // Not `BlurView`: on the web it paints a tint of its own over `style`, on top of which this wash would be a solid.
        <View style={[clip, WEB_MENU_BACKDROP]}>{layers}</View>
      ) : effective === 'blur' ? (
        <BlurView tint={theme} intensity={GLASS.menu.blur.intensity} style={clip}>
          {layers}
        </BlurView>
      ) : (
        <View style={clip}>{layers}</View>
      )
  } else if (effective === 'glass' && NativeGlass) {
    surface = (
      <NativeGlass
        glassEffectStyle="regular"
        colorScheme={theme}
        tintColor={tint ?? look.bar ?? undefined}
        isInteractive={interactive}
        style={clip}
      >
        {dense ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: denseWash(look) }]} />
        ) : null}
        {dense ? wash : null}
        <View style={contentStyle}>{children}</View>
      </NativeGlass>
    )
  } else if (effective === 'blur') {
    surface = (
      <BlurView
        tint={theme}
        intensity={GLASS.blurIntensity}
        style={[clip, styles.edge, { borderColor: look.hairline, backgroundColor: look.fill }]}
      >
        {wash}
        <View style={contentStyle}>{children}</View>
      </BlurView>
    )
  } else {
    surface = (
      <View
        style={[
          clip,
          styles.edge,
          { borderColor: reduced ? colors.border : look.hairline, backgroundColor: look.solid },
        ]}
      >
        {wash}
        <View style={contentStyle}>{children}</View>
      </View>
    )
  }

  return (
    <View
      testID={testID}
      pointerEvents={pointerEvents}
      onLayout={onLayout}
      style={[{ borderRadius: radius }, fill ? StyleSheet.absoluteFill : null, dropShadowShown(effective, shadow) ? look.dropShadow : null, style]}
    >
      {surface}
      {/* The native glass draws no rim of its own: over a flat page the group would vanish. The blur and solid
          surfaces carry their edge on the surface itself. A sibling layer, so it never fights the native view. */}
      {look.menu !== null || effective === 'glass' ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.edge,
            { borderRadius: radius, borderColor: look.menu?.edge ?? look.hairline },
            look.menu === null ? null : { boxShadow: look.menu.rim },
          ]}
        />
      ) : null}
    </View>
  )
}

interface WebBackdropStyle extends ViewStyle {
  readonly backdropFilter: string
  readonly WebkitBackdropFilter: string
}

const WEB_MENU_BACKDROP: WebBackdropStyle = {
  backdropFilter: GLASS.menu.blur.web,
  WebkitBackdropFilter: GLASS.menu.blur.web,
}

interface MenuLook {
  readonly wash: string
  readonly edge: string
  /** The light top edge, inside the hairline. */
  readonly rim: string
  readonly shadow: string
}

/** The dense glass of the menus (`GLASS.menu`): opaque under Reduce Transparency, nearly so where there is no blur. */
function menuLook(colors: ColorTokens, theme: ThemeMode, mode: GlassMode, reduced: boolean): MenuLook {
  const { tone, alpha, solidAlpha, rimAlpha, shadow } = GLASS.menu
  const dark = theme === 'dark'
  return {
    wash: reduced ? colors[tone] : withAlpha(colors[tone], mode === 'solid' ? solidAlpha : alpha[theme]),
    edge: reduced ? colors.border : withAlpha(colors.foreground, GLASS.hairlineAlpha[theme]),
    rim: `inset 0 1px 0 ${withAlpha(dark ? colors.foreground : colors.onPicture, rimAlpha[theme])}`,
    shadow: `0 ${String(shadow.offsetY)}px ${String(shadow.blur)}px ${withAlpha(dark ? colors.mediaBlack : colors.foreground, shadow.alpha[theme])}`,
  }
}

/** Blur / solid: on unless `shadow` is false. Native glass: only when `shadow` is true (a group over a flat page). */
export function dropShadowShown(mode: GlassMode, shadow: boolean | undefined): boolean {
  return mode === 'glass' ? shadow === true : shadow !== false
}

/** The wash a `dense` surface lays under the native glass: the bar's for a bar, the blur fallback's otherwise. */
export function denseWash(look: { readonly bar: string | null; readonly fill: string }): string {
  return look.bar ?? look.fill
}

/** Distance (points) within which grouped glass shapes merge on iOS 26. */
export const GLASS_GROUP_SPACING = 12

export interface GlassGroupProps extends Pick<ViewProps, 'testID' | 'pointerEvents'> {
  readonly children?: React.ReactNode
  readonly style?: StyleProp<ViewStyle>
  /** Merge distance; defaults to {@link GLASS_GROUP_SPACING}. */
  readonly spacing?: number
}

/** Which element a group renders as: the pure half of {@link GlassGroup}. */
export function resolveGroupMode(input: Parameters<typeof resolveGlassMode>[0], hasContainer: boolean): 'native' | 'plain' {
  return resolveGlassMode(input) === 'glass' && hasContainer ? 'native' : 'plain'
}

/**
 * Related glass shapes (a segmented capsule, a cluster of discs) drawn as ONE
 * glass body: on iOS 26 the system morphs and merges them as they approach.
 * Everywhere else — iOS before 26, Android, the web, Reduce Transparency — it is
 * the plain `View` the cluster already was, so layout never depends on it.
 */
export function GlassGroup({ children, style, spacing = GLASS_GROUP_SPACING, testID, pointerEvents }: GlassGroupProps): React.JSX.Element {
  const reduced = useReduceTransparency()
  const mode = resolveGroupMode(
    { os: Platform.OS, reduceTransparency: reduced, nativeGlass: hasNativeGlass() },
    NATIVE_GLASS_CONTAINER != null,
  )
  if (mode === 'native' && NATIVE_GLASS_CONTAINER) {
    const Container = NATIVE_GLASS_CONTAINER
    return (
      <Container spacing={spacing} style={style} testID={testID} pointerEvents={pointerEvents}>
        {children}
      </Container>
    )
  }
  return (
    <View style={style} testID={testID} pointerEvents={pointerEvents}>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  edge: { borderWidth: StyleSheet.hairlineWidth * 2 },
})
