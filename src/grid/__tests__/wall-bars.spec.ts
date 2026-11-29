import { describe, it, expect } from 'vitest'
import { hideStatusBar, wallBottomBarHidden, wallSeedBox, wallStatusBarHidden } from '../wall-bars.js'

describe('wallStatusBarHidden', () => {
  it('is hidden while the wall is the visible screen and not otherwise', () => {
    expect(wallStatusBarHidden({ screenActive: true })).toBe(true)
    expect(wallStatusBarHidden({ screenActive: false })).toBe(false)
  })
})

describe('wallSeedBox', () => {
  const insets = { top: 47, bottom: 34 }
  it('subtracts nothing for an edge whose bar is hidden', () => {
    expect(wallSeedBox({ width: 390, height: 844, insets, hidden: { top: true, bottom: true } })).toEqual({
      width: 390,
      height: 844,
    })
  })
  it('still subtracts the inset of a bar that is drawn', () => {
    expect(wallSeedBox({ width: 390, height: 844, insets, hidden: { top: true, bottom: false } }).height).toBe(810)
    expect(wallSeedBox({ width: 390, height: 844, insets, hidden: { top: false, bottom: false } }).height).toBe(763)
  })
  it('never goes negative', () => {
    expect(wallSeedBox({ width: 10, height: 20, insets, hidden: { top: false, bottom: false } }).height).toBe(0)
  })
})

describe('hideStatusBar', () => {
  it('hides, then restores on undo', () => {
    const calls: boolean[] = []
    const undo = hideStatusBar({ setHidden: (h) => calls.push(h) })
    expect(calls).toEqual([true])
    undo()
    expect(calls).toEqual([true, false])
  })
})

describe('wallBottomBarHidden', () => {
  it('is false on Android (the navigation bar is still drawn until phase 2) and true elsewhere', async () => {
    expect(wallBottomBarHidden('android')).toBe(false)
    expect(wallBottomBarHidden('ios')).toBe(true)
    expect(wallBottomBarHidden('web')).toBe(true)
  })
})
