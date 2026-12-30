import type { TextStyle } from 'react-native'

export type ThemeMode = 'dark' | 'light'

export interface ColorTokens {
  primary: string
  primaryForeground: string
  background: string
  backgroundElevated: string
  surface: string
  surfaceHover: string
  border: string
  borderSubtle: string
  foreground: string
  foregroundMuted: string
  foregroundSubtle: string
  foregroundDisabled: string
  success: string
  warning: string
  danger: string
  info: string
  /** A climate unit that is heating (planning#1422): a magenta, apart from the accent amber and from the alarm red. */
  heat: string
  /** Filled status chip: opaque background (`*Fill`) and the text put ON it (`*On`), >= 4.5:1. */
  successFill: string
  successOn: string
  warningFill: string
  warningOn: string
  dangerFill: string
  dangerOn: string
  infoFill: string
  infoOn: string
  heatFill: string
  heatOn: string
  /** The accent amber as a fill (planning#1422), with a dark ink on it: a button, a lit device. In light it is too pale to
   *  be read as a word, a glyph or a thin mark: a new one takes {@link accentInk}. About 150 older words and glyphs still
   *  use `primary`, the same amber, and are not migrated yet. */
  primaryFill: string
  primaryOn: string
  neutralFill: string
  neutralOn: string
  /** LIVE-edge accent — distinct from `danger` (which doubles as recording-red).
   *  Kind paint (the live cursor, the heatmap handle, recording) reads the hub
   *  palette, not this token. */
  live: string
  /** A starred favourite (the card's heart) — kept apart from `danger`, which reads as an alarm. */
  favourite: string
  /** The dim behind a sheet or a dialog. The web theme's `scrim`, value for value. */
  scrim: string
  /** Ink on a picture or a kind fill. White in both themes — it does not flip. */
  onPicture: string
  /** Glyph drawn on the video. The dark foreground, kept when the page is light. */
  onMedia: string
  /** Video letterbox, a swatch keyline, a drop shadow. Black in both themes. */
  mediaBlack: string
  /** Tile presence dot: the camera is reachable. Same emerald in both themes. */
  presence: string
  /** Tile presence dot: the camera is not reachable. Same zinc in both themes. */
  presenceOff: string
  /** Parked objects. Outside the class palette; the same steel in both themes. */
  stationary: string
  /** Three generic categories (blue, magenta, stone). The meaning is the app's own: always paired with a word or a shape, never colour alone. */
  categoryA: string
  categoryB: string
  categoryC: string
  /** Events embed page. Zinc, not the app's stone — this page sits on a light host. */
  eventsBackground: string
  eventsCard: string
  /** Card hover, border, and skeleton. One colour in each theme. */
  eventsRaised: string
  eventsText: string
  eventsMuted: string
  eventsChip: string
  /** The standard colour keys of a TV remote (A red, B green, C yellow, D blue). */
  remoteKeyRed: string
  remoteKeyGreen: string
  remoteKeyYellow: string
  remoteKeyBlue: string
}

const dark: ColorTokens = {
  primary: '#f59e42',
  primaryForeground: '#0c0a09',
  background: '#0c0a09',
  backgroundElevated: '#1c1917',
  surface: '#1c1917',
  surfaceHover: '#292524',
  border: '#292524',
  borderSubtle: '#1c1917',
  foreground: '#fafaf9',
  foregroundMuted: '#a8a29e',
  foregroundSubtle: '#78716c',
  foregroundDisabled: '#57534e',
  success: '#4ade80',
  warning: '#fbbf24',
  danger: '#f87171',
  info: '#60a5fa',
  heat: '#f06ac0',
  successFill: '#4ade80',
  successOn: '#0c0a09',
  warningFill: '#fbbf24',
  warningOn: '#0c0a09',
  dangerFill: '#f87171',
  dangerOn: '#0c0a09',
  infoFill: '#60a5fa',
  infoOn: '#0c0a09',
  heatFill: '#f06ac0',
  heatOn: '#0c0a09',
  primaryFill: '#f59e42',
  primaryOn: '#0c0a09',
  neutralFill: '#44403c',
  neutralOn: '#fafaf9',
  live: '#22d3ee',
  favourite: '#ff4d6d',
  scrim: '#00000099',
  onPicture: '#ffffff',
  onMedia: '#fafaf9',
  mediaBlack: '#000000',
  presence: '#34d399',
  presenceOff: '#71717a',
  stationary: '#8b98a5',
  categoryA: '#60a5fa',
  categoryB: '#e879f9',
  categoryC: '#d6d3d1',
  eventsBackground: '#09090b',
  eventsCard: '#18181b',
  eventsRaised: '#27272a',
  eventsText: '#fafafa',
  eventsMuted: '#a1a1aa',
  eventsChip: '#3f3f46',
  remoteKeyRed: '#ef4444',
  remoteKeyGreen: '#22c55e',
  remoteKeyYellow: '#eab308',
  remoteKeyBlue: '#3b82f6',
}

const light: ColorTokens = {
  primary: '#e67e22',
  primaryForeground: '#0c0a09',
  background: '#fafaf9',
  backgroundElevated: '#ffffff',
  surface: '#f5f5f4',
  surfaceHover: '#e7e5e4',
  border: '#d6d3d1',
  borderSubtle: '#e7e5e4',
  foreground: '#1c1917',
  foregroundMuted: '#57534e',
  foregroundSubtle: '#78716c',
  foregroundDisabled: '#a8a29e',
  success: '#16a34a',
  warning: '#d97706',
  danger: '#dc2626',
  info: '#2563eb',
  heat: '#c01a78',
  successFill: '#15803d',
  successOn: '#ffffff',
  warningFill: '#b45309',
  warningOn: '#ffffff',
  dangerFill: '#dc2626',
  dangerOn: '#ffffff',
  infoFill: '#2563eb',
  infoOn: '#ffffff',
  heatFill: '#c01a78',
  heatOn: '#ffffff',
  primaryFill: '#e67e22',
  primaryOn: '#0c0a09',
  neutralFill: '#57534e',
  neutralOn: '#ffffff',
  live: '#0891b2',
  favourite: '#ff4d6d',
  scrim: '#00000066',
  onPicture: '#ffffff',
  onMedia: '#fafaf9',
  mediaBlack: '#000000',
  presence: '#34d399',
  presenceOff: '#71717a',
  stationary: '#8b98a5',
  categoryA: '#2563eb',
  categoryB: '#a21caf',
  categoryC: '#57534e',
  eventsBackground: '#ffffff',
  eventsCard: '#f4f4f5',
  eventsRaised: '#e4e4e7',
  eventsText: '#18181b',
  eventsMuted: '#71717a',
  eventsChip: '#d4d4d8',
  remoteKeyRed: '#dc2626',
  remoteKeyGreen: '#16a34a',
  remoteKeyYellow: '#ca8a04',
  remoteKeyBlue: '#2563eb',
}

/** `tile` is a tile of a dashboard, rounder than a card. `pill` is a full-round end cap (any box shorter than 2 * 999). */
export const RADIUS = { sm: 4, md: 6, lg: 8, xl: 12, tile: 24, pill: 999 } as const
export const SPACING = { xs: 2, sm: 4, md: 8, lg: 12, xl: 16, '2xl': 24, '3xl': 32 } as const

/**
 * THE side gutter of every screen under a `ScopeBar` (Library, Settings, the
 * notification centre): the scope bar's own inset, so the content's edge lines
 * up with the control above it. `SPACING.xl`. Library used `SPACING.md` and
 * Settings `SPACING.xl`, so switching tab moved every left edge by 8 pt. 16 pt
 * still leaves a 390 pt phone two 177 pt tiles (`libraryTileWidth`).
 */
export const SCREEN_GUTTER = SPACING.xl

/**
 * Control and icon sizes for compact panels (the overlay settings panel).
 * `md` is the drawn size every control in such a panel uses; `lg` is the
 * minimum HIT area (44 pt, the platform touch floor) a control reaches through
 * `controlHitSlop`, so a 34 pt swatch stays easy to hit without growing.
 */
export const CONTROL = { sm: 28, md: 34, lg: 44 } as const
export const ICON = { sm: 14, md: 16, lg: 18 } as const

/** The `hitSlop` that lifts a control drawn at `size` to the `CONTROL.lg` hit area. */
export function controlHitSlop(size: number): { top: number; bottom: number; left: number; right: number } {
  const slop = Math.max(0, Math.ceil((CONTROL.lg - size) / 2))
  return { top: slop, bottom: slop, left: slop, right: slop }
}

/**
 * Liquid-glass surfaces (`GlassSurface`). Alphas are fractions applied to a
 * palette colour with {@link withAlpha}; nothing here is a colour of its own, so
 * the glass follows the theme key for key and the web CSS needs no new token.
 *
 * - `tintAlpha`: the `backgroundElevated` wash laid over the blur fallback.
 * - `hairlineAlpha`: the specular edge, a `foreground` at this alpha.
 * - `solidAlpha`: Android, where there is no blur — a translucent solid, never
 *   a faked blur. Reduce Transparency drops to 1 (opaque) plus a `border`.
 * - `bar` and `menu`: the denser washes of the tab bar and of the anchored menus.
 */
export const GLASS = {
  blurIntensity: 60,
  tintAlpha: { dark: 0.45, light: 0.55 },
  hairlineAlpha: { dark: 0.15, light: 0.12 },
  solidAlpha: 0.8,
  /**
   * The tab bar: a DARKER wash than the floating pills so a capsule that sits
   * over page content never blends into it. `tone` names the palette key the
   * wash is cut from (darker than `backgroundElevated` in both themes).
   */
  bar: {
    tone: { dark: 'background', light: 'surfaceHover' },
    alpha: { dark: 0.9, light: 0.9 },
  },
  /**
   * The anchored menus and popovers: DENSE glass (operator, 2026-12-25; they were opaque from 2026-11-27 because the page
   * showed through). The colour behind passes softly, shapes and text do not. `alpha` is the thinnest wash that holds
   * every menu ink at 4.5:1 over the worst page, pure white in dark and pure black in light: `menu-glass-contrast.spec`
   * computes it, so thin it there first. `solidAlpha` is Android, which has no blur. `rimAlpha` is the light top edge
   * (`foreground` in dark, `onPicture` in light) and `shadow` the drop that detaches the card from the page.
   */
  menu: {
    tone: 'backgroundElevated',
    alpha: { dark: 0.89, light: 0.87 },
    solidAlpha: 0.97,
    blur: { intensity: 80, web: 'saturate(180%) blur(26px)' },
    rimAlpha: { dark: 0.22, light: 0.9 },
    shadow: { offsetY: 14, blur: 38, alpha: { dark: 0.67, light: 0.2 } },
  },
} as const

/**
 * The geometry of an anchored menu. The rows sit `inset` inside the card, so a pressed row's highlight is concentric with
 * the card's corner (`rowRadius` = `radius` - `inset`). `gap` detaches the card from its button. `minWidth` / `maxWidth`
 * bound a menu that is as wide as its entries (`AnchoredMenu` `fit`); the viewport's gutters bound every menu.
 */
export const MENU = {
  radius: 26,
  inset: SPACING.md,
  rowRadius: 18,
  gap: 8,
  minWidth: 180,
  maxWidth: 360,
  highlightAlpha: { dark: 0.09, light: 0.07 },
} as const

/** The fill of a pressed menu row. */
export function menuHighlight(mode: ThemeMode): string {
  return withAlpha(THEME[mode].foreground, MENU.highlightAlpha[mode])
}

/**
 * The glass group standard (planning#1302, "Bar 40"): ONE bar for every group of glass controls —
 * the camera header and cards, the screen header's actions, the playback bar's groups, the
 * timeline toolbar and floating tools, the connecting pill. `GlassActionBar` draws it; a surface
 * that needs a different size derives it from here, it does not pick its own.
 *
 * `segment` is the 44 pt hit; a `dense` bar (the timeline's rows) draws `height - denseInset`
 * (36) and keeps the 44 pt hit through slop. A separator is a hairline `divider.height` tall in
 * `border`, only between sub-groups. The glass edge is a hairline pair, rounded up to `edge`; it is
 * drawn on native glass too (a rim laid over the system view), or a group over a flat page would
 * vanish. The soft drop shadow is only for a group over a flat page (the timeline's bars and
 * tools, the playback bar's groups): `GlassActionBar` `shadow` is off by default, and a bar over
 * video (the camera header and cards) keeps it off.
 */
export const GLASS_BAR = {
  height: 40,
  padX: SPACING.sm,
  segment: 44,
  denseInset: 4,
  glyph: 18,
  slop: 2,
  edge: 2,
  caption: { font: 13, padX: SPACING.md, gap: SPACING.sm },
  divider: { height: 16, marginX: SPACING.sm },
} as const

/**
 * The camera header's LEFT pill (‹ date › + camera switch), 20% narrower than the default
 * segments so the actions at the right keep their room (planning#1374): 44 -> 32 per segment,
 * the date word's side padding 8 -> 5. The 44 pt hit comes back through slop.
 */
export const GLASS_BAR_COMPACT = { segment: 32, captionPadX: 5 } as const

/**
 * The status badges at the end of the camera header's right pill (planning#1374): tighter than
 * the default so linked devices AND PTZ stay flat on a phone. `gap` between badges, `inset` the
 * pill's side padding around them, `gapBar` the bar's gap between its three children.
 */
export const GLASS_BAR_BADGES = { icon: 14, gap: SPACING.xs, inset: 0, gapBar: SPACING.sm } as const

/** The width of one segment of a bar `height` tall: the 44 pt hit, or the dense `height - 4`. */
export function glassBarSegment(height: number, dense: boolean): number {
  return dense ? height - GLASS_BAR.denseInset : GLASS_BAR.segment
}

/**
 * A palette colour at a given opacity: `#rgb` / `#rrggbb` in, `rgba()` out
 * (the one form React Native and the web both read). A colour that is not a hex
 * literal is returned unchanged rather than guessed at.
 */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)
  if (!m) return color
  const hex = m[1]!.length === 3 ? m[1]!.replace(/./g, (c) => c + c) : m[1]!
  const a = Math.min(1, Math.max(0, alpha))
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`
}

/** Opacity of the scrim under text drawn ON a picture (a tile's when · where, a media badge). */
export const MEDIA_SCRIM_ALPHA = 0.72

/**
 * The scrim under text drawn ON a picture: the page background at
 * {@link MEDIA_SCRIM_ALPHA}, with `foreground` text on it. Follows the theme —
 * a light scrim with dark text on light, a dark one on dark — instead of a
 * black-and-white overlay that ignores it.
 */
export function mediaScrim(colors: Pick<ColorTokens, 'background'>): string {
  return withAlpha(colors.background, MEDIA_SCRIM_ALPHA)
}

/** Opacity of the dim drawn over live video behind a cell panel. */
export const BACKDROP_ALPHA = 0.6

/**
 * Typography scale. No custom `fontFamily` — the platform default is kept so we
 * inherit native system font rendering. Sizes/weights only, mirroring the flat
 * const style of SPACING/RADIUS.
 */
export const TYPOGRAPHY = {
  size: { xs: 11, sm: 12, md: 14, lg: 16, xl: 20, xxl: 26, xxxl: 30 },
  weight: { regular: '500', medium: '600', bold: '700' },
} as const

/**
 * Spread into a Text style so numeric digits keep a constant advance width —
 * stops clock/time labels from jittering as they tick. Typed as a TextStyle
 * fragment so it composes cleanly inside StyleSheet.create and inline arrays.
 */
export const TABULAR: Pick<TextStyle, 'fontVariant'> = { fontVariant: ['tabular-nums'] }

export const THEME: Record<ThemeMode, ColorTokens> = { dark, light }

/** The brown amber {@link accentInk} takes in light: 6.8:1 on the page, 5.6:1 and 5.1:1 on a 20% and a 30% amber wash. */
const LIGHT_ACCENT_INK = '#92400e'

/**
 * The accent as INK (planning#1422): a lit tab, an active glyph on glass, a text action, a check mark, a small dot. The
 * light amber is about 2.8:1 on a light page, so there it is {@link LIGHT_ACCENT_INK}, dark enough for the amber wash
 * under a lit tab or an active glass button too (`warningFill` is not); the dark amber reads on dark as it is.
 */
export function accentInk(mode: ThemeMode): string {
  return mode === 'light' ? LIGHT_ACCENT_INK : dark.primaryFill
}

/** The deeper red {@link dangerInk} takes in light: `danger` is 4.8:1 on white, which leaves the menu glass no room. */
const LIGHT_DANGER_INK = '#b91c1c'

/** `danger` as INK on the menu glass: a destructive row, a failure's reason. The same red as `danger` in dark. */
export function dangerInk(mode: ThemeMode): string {
  return mode === 'light' ? LIGHT_DANGER_INK : dark.danger
}

/** The logo's own artwork colours (the splash animation) — brand art, the same in both themes. */
export const LOGO_ART = {
  seed: '#f59e42',
  lensOuter: '#1c1917',
  lensEdge: '#0c0a09',
  lensInner: '#44403c',
  pupil: '#0c0a09',
  blade: '#57534e',
  glint: '#fafaf9',
  nodeSmallFill: '#fafaf9',
} as const

/** The native splash background by colour scheme; the JS overlay paints the same. */
export const SPLASH_BACKGROUND = { light: '#f5f5f4', dark: '#1c1917' } as const

/** The logo's orbit colour by colour scheme (the node ring is the background). */
export const SPLASH_ORBIT = { light: '#57534e', dark: '#d6d3d1' } as const

/**
 * The sky, on the native widgets (planning#1728, #1733): the tones of a weather icon on a page, and the faces of the weather
 * widget, whose background follows the sky in light and in dark alike. The ink on a face is `onPicture`. The native side
 * reads them from the generated `SkyPalette` (`npm run gen:native-palette`).
 */
export const SKY = {
  sun: '#f5a623',
  cloud: '#9aa3af',
  rain: '#3b82f6',
  faceSun: '#ffd23f',
  faceRain: '#7dd3fc',
  clearTop: '#3e86d8',
  clearBottom: '#7db4ea',
  cloudTop: '#747b87',
  cloudBottom: '#555c66',
  nightTop: '#101a33',
  nightBottom: '#2b3a5e',
  cold: '#8fd3f4',
  warm: '#ffd66b',
} as const
