/**
 * settings-frame — `SettingsFrame` and `useSettingsDraft` (host API 39, planning#1801): a settings screen as the
 * kit draws it. A fixed tab header, one screen scroller per opened tab (kept mounted, so its scroll position and its
 * draft stay) and, from that scroller, the keyboard room and the fixed Save / Discard bar.
 */
import React, { useCallback, useState } from 'react'
import { Keyboard, Platform, StyleSheet, View, type ViewStyle } from 'react-native'

import { ScreenScroll } from '../components/ui/KitScreenScroll.js'
import { useSaveSlot, useSaveSlotEntry } from '../components/ui/save-slot.js'
import { SegmentedTabs } from '../components/ui/SegmentedTabs.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { openedTabs, selectedTab } from './settings-frame-model.js'

export interface SettingsFrameTab {
  readonly id: string
  /** Already translated. */
  readonly label: string
  readonly render: () => React.ReactElement
}

export interface SettingsFrameProps {
  /** Two or more draw the fixed tab header; one is drawn without a header. Give `tabs` or `children`, not both. */
  readonly tabs?: readonly SettingsFrameTab[]
  /** Controlled selection. Without it the frame keeps the selected tab itself. An id that is not offered shows the first. */
  readonly selected?: string
  readonly onSelect?: (id: string) => void
  /** The page without tabs. */
  readonly children?: React.ReactNode
  readonly testID?: string
}

export interface SettingsDraft {
  /** How many changes wait. 0 and no `invalid`: no bar. */
  readonly pending: number
  /** A field holds something that is not a value: Save rests. */
  readonly invalid?: boolean
  /** The save is in flight. */
  readonly saving?: boolean
  readonly onSave: () => void
  readonly onDiscard: () => void
}

/**
 * Hands a form's unsaved state to the screen scroller around it (a `SettingsFrame` tab, a `KitScreenScroll`). True:
 * it draws the bar, so the form draws none. False: nothing around does, the form draws its own `SaveDiscardBar`.
 */
export function useSettingsDraft({ pending, invalid = false, saving = false, onSave, onDiscard }: SettingsDraft): boolean {
  const slot = useSaveSlot()
  const held = pending > 0 || invalid
  useSaveSlotEntry(slot, held ? { pending, dirty: true, saving, invalid } : null, { onSave, onDiscard })
  return slot !== null
}

/** THE frame of a settings screen, under the screen's own toolbar. It owns the scrolling: never put one around it. */
export function SettingsFrame({ tabs, selected, onSelect, children, testID = 'settings-frame' }: SettingsFrameProps): React.JSX.Element {
  if (tabs === undefined) {
    return (
      <View style={styles.fill} testID={testID}>
        <Body>{children}</Body>
      </View>
    )
  }
  return <TabbedFrame tabs={tabs} selected={selected} onSelect={onSelect} testID={testID} />
}

interface TabbedFrameProps {
  readonly tabs: readonly SettingsFrameTab[]
  readonly selected: string | undefined
  readonly onSelect: ((id: string) => void) | undefined
  readonly testID: string
}

function TabbedFrame({ tabs, selected, onSelect, testID }: TabbedFrameProps): React.JSX.Element {
  const { colors } = useTheme()
  const ids = tabs.map((tab) => tab.id)
  const [own, setOwn] = useState<string | undefined>(undefined)
  const shown = selectedTab(ids, selected ?? own)
  const [held, setHeld] = useState<readonly string[]>([])
  const opened = openedTabs(held, ids, shown)
  // Settled while rendering, so a tab that stops being offered takes its draft with it at once.
  if (opened.length !== held.length || opened.some((id, index) => held[index] !== id)) setHeld(opened)
  const [dirty, setDirty] = useState<Readonly<Record<string, boolean>>>({})
  const mark = useCallback((id: string, value: boolean): void => setDirty((current) => ((current[id] ?? false) === value ? current : { ...current, [id]: value })), [])
  const open = (id: string): void => {
    // A field left behind must not keep the keyboard, or take what is typed.
    Keyboard.dismiss()
    setOwn(id)
    onSelect?.(id)
  }
  return (
    <View style={styles.fill} testID={testID}>
      {tabs.length > 1 && shown !== undefined ? (
        <View style={[styles.header, { borderBottomColor: colors.borderSubtle }]}>
          <SegmentedTabs
            options={tabs.map((tab) => ({ id: tab.id, label: tab.label, dot: opened.includes(tab.id) && dirty[tab.id] === true }))}
            value={shown}
            onChange={open}
            testID={`${testID}-tabs`}
          />
        </View>
      ) : null}
      <View style={styles.fill}>
        {tabs
          .filter((tab) => opened.includes(tab.id))
          .map((tab) => (
            <Panel key={tab.id} tab={tab} visible={tab.id === shown} onDirty={mark} />
          ))}
      </View>
    </View>
  )
}

function Panel({ tab, visible, onDirty }: { readonly tab: SettingsFrameTab; readonly visible: boolean; readonly onDirty: (id: string, dirty: boolean) => void }): React.JSX.Element {
  const report = useCallback((dirty: boolean): void => onDirty(tab.id, dirty), [onDirty, tab.id])
  return (
    <View
      testID={`settings-tab-${tab.id}`}
      style={[styles.panel, visible ? null : HIDDEN]}
      aria-hidden={!visible}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      <Body onDirtyChange={report}>{tab.render()}</Body>
    </View>
  )
}

function Body({ children, onDirtyChange }: { readonly children: React.ReactNode; readonly onDirtyChange?: (dirty: boolean) => void }): React.JSX.Element {
  return (
    <ScreenScroll contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" {...(onDirtyChange === undefined ? {} : { onDirtyChange })}>
      {children}
    </ScreenScroll>
  )
}

/**
 * A tab that is not showing stays laid out, so it keeps its place. On the web it must also leave the keyboard's tab
 * order, which only `visibility` does.
 */
const HIDDEN: ViewStyle = Platform.OS === 'web' ? Object.assign({ opacity: 0, pointerEvents: 'none' as const }, { visibility: 'hidden' }) : { opacity: 0, pointerEvents: 'none' }

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, borderBottomWidth: 1 },
  panel: { ...StyleSheet.absoluteFill },
  body: { padding: SPACING.lg, gap: SPACING.lg },
})
