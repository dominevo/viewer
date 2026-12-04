/**
 * One bottom-bar entry as a control. On the web it is a real link — an `<a href>` carrying the
 * entry's route (base path included, so "open in a new tab" and cmd-click land on the same
 * screen) — and only an unmodified primary click is intercepted to switch in-app. On a device
 * nothing changes: the same touchable as before.
 */
import React from 'react'
import { Platform, TouchableOpacity, type StyleProp, type TextStyle } from 'react-native'
import { Link, type Href } from 'expo-router'

import { isPlainPrimaryClick } from './nav-link-click.js'

export interface NavItemLinkProps {
  readonly href: Href
  /** What a plain press does (the in-app switch). */
  readonly onPress: () => void
  readonly style: StyleProp<TextStyle>
  readonly children: React.ReactNode
}

export function NavItemLink({ href, onPress, style, children }: NavItemLinkProps): React.JSX.Element {
  if (Platform.OS !== 'web') {
    return (
      <TouchableOpacity onPress={onPress} style={style} activeOpacity={0.7}>
        {children}
      </TouchableOpacity>
    )
  }
  return (
    <Link
      href={href}
      style={style}
      onPress={(e) => {
        // The link's own handler navigates unless the event is already prevented — ours is the
        // one routing (per-tab state, pop to root), so a plain click is claimed here.
        if (!isPlainPrimaryClick(e)) return
        if ('preventDefault' in e) e.preventDefault()
        onPress()
      }}
    >
      {children}
    </Link>
  )
}
