/**
 * Mounts the server page and opens one of its tabs (planning#1129): the sections of an account, its security, its
 * notifications and its network each sit on their own tab, so a spec for one of them opens it first.
 */
import React from 'react'
import { act, fireEvent, screen, type RenderResult } from '@testing-library/react'

import { ServerPageBody } from '../screens/settings/ServerPage.js'
import { mountScreen, type MountOptions } from './mount.js'

export function mountServerTab(tab: string, options: MountOptions = {}): RenderResult {
  const rendered = mountScreen(React.createElement(ServerPageBody), options)
  // The tab bar is the first element carrying the label; a section may repeat it as its title.
  const [bar] = screen.getAllByText(tab)
  if (bar === undefined) throw new Error(`no ${tab} tab`)
  act(() => {
    fireEvent.click(bar)
  })
  return rendered
}
