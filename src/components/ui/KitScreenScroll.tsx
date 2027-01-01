import React, { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance, type ScrollViewProps, type ViewInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { useBottomNavInset } from '../../navigation/bottom-nav-inset.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, withAlpha } from '../../theme/tokens.js'
import { useControlDragActive } from './control-drag-lock.js'
import { revealScrollerOf, useKeyboardReveal, type RevealScroller } from './KeyboardInset.js'
import { screenScrollContentStyle, splitScrollStyle } from './kit-screen-scroll-model.js'
import { SaveDiscardBarView } from './SaveDiscardBar.js'
import type { SaveEntry } from './save-slot-model.js'
import { ModalSurfaceContext, SaveSlotContext, SaveSlotStore } from './save-slot.js'

export type KitScreenScrollProps = ScrollViewProps & { readonly ref?: React.Ref<ScrollViewInstance> }

/**
 * A screen-level ScrollView for an addon app; use it for every screen scroller instead of `ScrollView`.
 * Its last row can always be reached: the content ends above the floating bottom bar of AppSections or
 * above the software keyboard, whichever is higher, and the focused field is brought into view. A
 * `SaveDiscardBar` (so a `SettingsSchemaForm` too) drawn anywhere inside is shown in a fixed place at the
 * bottom. While a control on it is being dragged it stands still. A `horizontal` one is a plain strip.
 */
export function KitScreenScroll(props: KitScreenScrollProps): React.JSX.Element {
  return props.horizontal === true ? <ScrollStrip {...props} /> : <ScreenScroll {...props} />
}

function ScrollStrip({ contentContainerStyle, scrollEnabled = true, ...rest }: KitScreenScrollProps): React.JSX.Element {
  const inset = useBottomNavInset()
  const dragging = useControlDragActive()
  return <ScrollView {...rest} scrollEnabled={scrollEnabled && !dragging} contentContainerStyle={screenScrollContentStyle(contentContainerStyle, inset)} />
}

export type ScreenScrollProps = KitScreenScrollProps & {
  /** Told when a form inside starts or stops holding something unsaved. */
  readonly onDirtyChange?: (dirty: boolean) => void
}

/** {@link KitScreenScroll}, downwards. `SettingsFrame` uses it for each tab. */
export function ScreenScroll({
  ref,
  style,
  contentContainerStyle,
  scrollEnabled = true,
  onLayout,
  onScroll,
  onContentSizeChange,
  scrollEventThrottle = 16,
  automaticallyAdjustKeyboardInsets,
  onDirtyChange,
  children,
  ...rest
}: ScreenScrollProps): React.JSX.Element {
  const inset = useBottomNavInset()
  const dragging = useControlDragActive()
  const inModal = useContext(ModalSurfaceContext)
  const [store] = useState(() => new SaveSlotStore())
  const entry = useSyncExternalStore(store.subscribe, store.read, store.read)
  const [barHeight, setBarHeight] = useState(0)
  const bar = entry === null ? 0 : barHeight
  const scrollRef = useRef<ScrollViewInstance>(null)
  const scroller = useCallback((): RevealScroller | null => revealScrollerOf(scrollRef.current), [])
  const reveal = useKeyboardReveal(scroller, bar)
  const setRef = useCallback(
    (view: ScrollViewInstance | null) => {
      scrollRef.current = view
      if (typeof ref === 'function') ref(view)
      else if (ref !== null && ref !== undefined) ref.current = view
    },
    [ref],
  )
  const dirty = entry !== null && (entry.dirty || entry.invalid)
  const latestDirtyChange = useRef(onDirtyChange)
  useEffect(() => {
    latestDirtyChange.current = onDirtyChange
  })
  useEffect(() => {
    latestDirtyChange.current?.(dirty)
  }, [dirty])

  const { outer, inner } = splitScrollStyle(style)
  const box = useRef<ViewInstance>(null)
  const safeGap = useBottomSafeGap(box)
  return (
    <View
      // The box stands where the scroll view stood: its layout is what the caller is told, and it hears of a move too.
      ref={box}
      style={[styles.box, outer]}
      onLayout={(event) => {
        safeGap.measure()
        reveal.onLayout(event)
        onLayout?.(event)
      }}
    >
      {/* Around the scroll view, never inside: its children stay its children, for `stickyHeaderIndices`. */}
      <SaveSlotContext.Provider value={inModal ? null : store}>
        <ScrollView
          {...rest}
          ref={setRef}
          style={inner}
          scrollEnabled={scrollEnabled && !dragging}
          scrollEventThrottle={scrollEventThrottle}
          {...(automaticallyAdjustKeyboardInsets === undefined ? {} : { automaticallyAdjustKeyboardInsets })}
          contentContainerStyle={screenScrollContentStyle(contentContainerStyle, inset, {
            overlap: reveal.overlap,
            bar,
            nativeKeyboard: automaticallyAdjustKeyboardInsets === true && Platform.OS === 'ios',
          })}
          onContentSizeChange={(width, height) => {
            store.remeasure()
            onContentSizeChange?.(width, height)
          }}
          onScroll={(event) => {
            reveal.onScroll(event)
            onScroll?.(event)
          }}
        >
          {children}
        </ScrollView>
      </SaveSlotContext.Provider>
      {entry === null ? null : (
        <SaveDock entry={entry} store={store} lift={Math.max(inset, reveal.overlap)} safeGap={safeGap.gap} onHeight={setBarHeight} />
      )}
    </View>
  )
}

/** px of the home indicator a box reaches into: none for one that ends above it. */
function useBottomSafeGap(box: React.RefObject<ViewInstance | null>): { readonly gap: number; readonly measure: () => void } {
  const safe = useSafeAreaInsets().bottom
  const { height: windowHeight } = useWindowDimensions()
  const [below, setBelow] = useState<number | null>(null)
  const measure = useCallback(() => {
    box.current?.measureInWindow((_x, y, _width, height) => {
      if (height > 0) setBelow(windowHeight - (y + height))
    })
  }, [box, windowHeight])
  return { gap: below === null ? 0 : Math.max(0, Math.round(safe - Math.max(0, below))), measure }
}

interface SaveDockProps {
  readonly entry: SaveEntry
  readonly store: SaveSlotStore
  /** px from the bottom of the scroller to what covers it: the bottom bar or the keyboard. */
  readonly lift: number
  readonly safeGap: number
  readonly onHeight: (height: number) => void
}

/** The fixed Save / Discard place. Its measured height is what the content keeps clear. */
function SaveDock({ entry, store, lift, safeGap, onHeight }: SaveDockProps): React.JSX.Element {
  const { colors, mode } = useTheme()
  const { pending, message, dirty, saving, invalid, testID } = entry
  const shadow = withAlpha(mode === 'dark' ? colors.background : colors.foreground, mode === 'dark' ? 0.5 : 0.18)
  return (
    <View testID="screen-save-dock" pointerEvents="box-none" style={[styles.dock, { bottom: lift }]}>
      <View
        testID="screen-save-slot"
        pointerEvents="box-none"
        style={[styles.slot, { paddingBottom: SPACING.md + (lift > 0 ? 0 : safeGap) }]}
        onLayout={(event) => onHeight(Math.round(event.nativeEvent.layout.height))}
      >
        <View style={[styles.raised, { boxShadow: `0 6px 18px ${shadow}` }]}>
          <DockBar pending={pending} message={message} dirty={dirty} saving={saving} invalid={invalid} testID={testID} onSave={store.save} onDiscard={store.discard} />
        </View>
      </View>
    </View>
  )
}

interface DockBarProps {
  readonly pending: number | null
  readonly message: string | undefined
  readonly dirty: boolean
  readonly saving: boolean
  readonly invalid: boolean
  readonly testID: string | undefined
  readonly onSave: () => void
  readonly onDiscard: () => void
}

function DockBar({ pending, message, dirty, saving, invalid, testID, onSave, onDiscard }: DockBarProps): React.JSX.Element {
  const { t } = useTranslation()
  const line = message ?? (pending === null ? undefined : pending > 0 ? t('v2.kitSettings.pending', { count: pending }) : t('v2.saveBar.invalid'))
  return (
    <SaveDiscardBarView
      {...(line === undefined ? {} : { message: line })}
      {...(testID === undefined ? {} : { testID })}
      dirty={dirty}
      saving={saving}
      saveDisabled={invalid}
      onSave={onSave}
      onDiscard={onDiscard}
    />
  )
}

const styles = StyleSheet.create({
  // What a ScrollView gives itself, so the box takes the room the bare scroller took.
  box: { flexGrow: 1, flexShrink: 1 },
  dock: { position: 'absolute', left: 0, right: 0 },
  slot: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.md },
  raised: { borderRadius: RADIUS.lg },
})
