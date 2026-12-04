import React from 'react'
import { View, type ViewProps } from 'react-native'

const Passthrough = ({ children, style }: ViewProps): React.ReactElement => <View style={style}>{children}</View>

export const Tabs = Passthrough
export const TabList = Passthrough
export const TabSlot = (): React.ReactElement => React.createElement(View, null)
export const TabTrigger = Passthrough

/** The tab names `switchTab` was asked for, and which tab the stub calls focused. */
let switched: string[] = []
let focusedTab: string | null = null

export function resetTabsStub(): void {
  switched = []
  focusedTab = null
}

export function setTestFocusedTab(name: string | null): void {
  focusedTab = name
}

export function tabSwitchCalls(): readonly string[] {
  return switched
}

export function useTabTrigger(_options: { readonly name: string }): {
  readonly switchTab: (name: string) => void
  readonly getTrigger: (name: string) => { readonly isFocused: boolean }
} {
  return {
    switchTab: (name) => {
      switched = [...switched, name]
    },
    getTrigger: (name) => ({ isFocused: focusedTab === name }),
  }
}
