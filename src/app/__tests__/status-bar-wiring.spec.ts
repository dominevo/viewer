import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { detailStatusBar, themeStatusBarStyle, WALL_STATUS_BAR } from '../status-bar-options.js'

const root = resolve(__dirname, '../../..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')

describe('status bar options', () => {
  it('follows the theme with the inverse foreground', () => {
    expect(themeStatusBarStyle('dark')).toBe('light')
    expect(themeStatusBarStyle('light')).toBe('dark')
  })
  it('the wall hides the bar', () => {
    expect(WALL_STATUS_BAR.statusBarHidden).toBe(true)
  })
  it('camera detail hides only in fill, forcing light text there', () => {
    expect(detailStatusBar({ fill: true, mode: 'light' })).toMatchObject({ statusBarHidden: true, statusBarStyle: 'light' })
    expect(detailStatusBar({ fill: false, mode: 'light' })).toMatchObject({ statusBarHidden: false, statusBarStyle: 'dark' })
  })
})

describe('status bar wiring (iOS 27 no-ops the app-level setters)', () => {
  it('Info.plist opts into view-controller-based appearance', () => {
    expect(read('app.config.ts')).toMatch(/UIViewControllerBasedStatusBarAppearance:\s*true/)
  })
  it('the wall and camera detail drive the bar through screen options', () => {
    expect(read('src/screens/GridViewScreen.tsx')).toMatch(/<Stack\.Screen options=\{WALL_STATUS_BAR\}/)
    expect(read('src/screens/CameraDetailScreen.tsx')).toMatch(/<Stack\.Screen options=\{detailStatusBar\(/)
  })
  it('the (app) stack defaults to the theme style', () => {
    expect(read('app/(app)/_layout.tsx')).toMatch(/statusBarStyle:\s*themeStatusBarStyle\(mode\)/)
  })
})
