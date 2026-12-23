/**
 * Give the device Row list the width jsdom never measures.
 *
 * `DeviceRowList` draws no row until `onLayout` told it how wide it is (one
 * column draws the compact Row, two the two-level one, and it must not flash
 * the wrong one). A spec that mounts a screen holding the list waits for it
 * here, then delivers a width; the rows appear after that.
 */
import { screen } from '@testing-library/react'

import { deliverLayoutTo } from './layout-control.js'

/** Wide enough for two columns: the two-level Row. */
export const ROW_LIST_WIDE = 808
/** A phone's list: one column, the compact Row. */
export const ROW_LIST_PHONE = 358

const ROW_LIST_HEIGHT = 300

/** Waits for every mounted Row list and lays each out at `width`. */
export async function measureRowLists(width: number = ROW_LIST_WIDE): Promise<void> {
  const lists = await screen.findAllByTestId('device-row-list')
  for (const list of lists) deliverLayoutTo(list, { width, height: ROW_LIST_HEIGHT })
}
