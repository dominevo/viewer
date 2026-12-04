/**
 * media-header — the actions the media section roots declare into the shell's top bar
 * (Search, Settings). Pure: the layout binds the router and the icons.
 */
import type { Href } from 'expo-router'
import type { LucideIcon } from '../lib/icons.js'
import type { ShellActionDecl } from '../shell/shell-frame-types.js'
import { MEDIA_SEARCH, MEDIA_SETTINGS } from './media-routes.js'

export const MEDIA_SEARCH_ACTION_ID = 'media-search'
export const MEDIA_SETTINGS_ACTION_ID = 'media-settings'

export function mediaRootActions(deps: {
  readonly searchLabel: string
  readonly settingsLabel: string
  readonly searchIcon: LucideIcon
  readonly settingsIcon: LucideIcon
  readonly open: (href: Href) => void
}): readonly ShellActionDecl[] {
  return [
    { id: MEDIA_SEARCH_ACTION_ID, icon: deps.searchIcon, label: deps.searchLabel, onPress: () => deps.open(MEDIA_SEARCH) },
    { id: MEDIA_SETTINGS_ACTION_ID, icon: deps.settingsIcon, label: deps.settingsLabel, onPress: () => deps.open(MEDIA_SETTINGS) },
  ]
}
