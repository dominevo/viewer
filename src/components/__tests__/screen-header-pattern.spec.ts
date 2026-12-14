import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { HEADER_BUTTON_SIZE } from '../screen-header-metrics.js'
import { GLASS_BUTTON_SIZE } from '../ui/GlassButton.js'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (name === '__tests__') return []
    return statSync(full).isDirectory() ? walk(full) : full.endsWith('.tsx') ? [full] : []
  })
}

const SCREENS = walk(path.join(SRC, 'screens')).map((file) => ({
  rel: path.relative(SRC, file),
  src: readFileSync(file, 'utf8'),
}))

describe('one header pattern', () => {
  it('the header button is the same size as every other glass button', () => {
    expect(HEADER_BUTTON_SIZE).toBe(GLASS_BUTTON_SIZE)
  })

  it('no screen renders its own back glyph: the back button is ScreenHeader\'s', () => {
    const offenders = SCREENS.filter((s) => /<(ChevronLeft|ArrowLeft)\b/.test(s.src)).map((s) => s.rel)
    expect(offenders).toEqual([])
  })

  it('a screen that goes back by itself wears the shared header (or the floating twin)', () => {
    // AddServerScreen: the sign-in flow has no app chrome yet. The detail
    // screens reach back through the stream chrome (CameraDetailScreen) or the
    // wall bar (GridViewScreen), which are glass buttons of their own.
    // DeviceDetailScreen is a sheet over the screen it opened from: it closes
    // through the sheet's own header (`SheetHeader`), and then pops its route.
    // PersonalDeviceSetupScreen draws `ScreenHeader` through its `SetupLayout`
    // (SetupSteps.tsx), checked by the second assertion below.
    const EXEMPT = new Set([
      'screens/AddServerScreen.tsx',
      'screens/CameraDetailScreen.tsx',
      'screens/DeviceDetailScreen.tsx',
    ])
    const offenders = SCREENS.filter(
      (s) =>
        /router\.back\(\)/.test(s.src) &&
        !EXEMPT.has(s.rel) &&
        !/ScreenHeader|EditorScroll|BackChip|<SetupLayout/.test(s.src),
    ).map((s) => s.rel)
    expect(offenders).toEqual([])
    const setupLayout = SCREENS.find((s) => s.rel === 'screens/personal-device/SetupSteps.tsx')
    expect(setupLayout?.src).toContain('<ScreenHeader')
  })

  const MIGRATED: readonly string[] = [
    'screens/CamerasManageScreen.tsx',
    'screens/GridBuilderScreen.tsx',
    'screens/retrain/editor/RetrainEditorScreen.tsx',
    'screens/GeneralSettingsScreen.tsx',
    'screens/artifacts/ArtifactsScreen.tsx',
    'screens/notifications/NotificationCenterScreen.tsx',
    'screens/notifications/RuleHistoryScreen.tsx',
  ]
  for (const rel of MIGRATED) {
    it(`${rel} uses ScreenHeader`, () => {
      expect(SCREENS.find((s) => s.rel === rel)?.src).toContain('<ScreenHeader')
    })
  }

  it('header action buttons are declared as `actions`, never drawn as a Pressable in `right`', () => {
    for (const s of SCREENS) {
      expect(/<ScreenHeader[\s\S]*?right=\{\s*<(View|Pressable)/.test(s.src), s.rel).toBe(false)
    }
  })

  it('the GridView floating back is the shell\'s ‹ chevron at the header\'s position', () => {
    const src = SCREENS.find((s) => s.rel === 'screens/GridViewScreen.tsx')?.src ?? ''
    // The SAME back control the frame's bar draws (`ShellBackButton`), not a copy.
    expect(src).toContain('<ShellBackButton')
    expect(src).toContain('HEADER_PADDING_TOP')
  })

  it('ScreenHeader declares into the ONE shell bar and draws a row only where no bar exists (planning#964)', () => {
    const header = readFileSync(path.join(SRC, 'components/ScreenHeader.tsx'), 'utf8')
    expect(header).toContain('useShellHeader(')
    expect(header).toContain('<ScreenToolbar')
    // No bar of its own: no blur panel, no back glyph, no Pressable.
    expect(header).not.toContain('BlurView')
    expect(header).not.toContain('<ShellBackButton')
    expect(header).not.toContain('<Pressable')
  })

  it('the toolbar is left-aligned: the title block follows Back and takes the row, never centred', () => {
    const toolbar = readFileSync(path.join(SRC, 'components/ui/ScreenToolbar.tsx'), 'utf8')
    const title = readFileSync(path.join(SRC, 'shell/BarTitle.tsx'), 'utf8')
    expect(toolbar).toContain('<BarTitle')
    expect(title).toMatch(/titleBlock:\s*\{\s*flex:\s*1/)
    expect(title).not.toMatch(/textAlign:\s*['"]center|justifyContent:\s*['"]center|position:\s*['"]absolute/)
    expect(toolbar).not.toMatch(/textAlign:\s*['"]center|justifyContent:\s*['"]center|position:\s*['"]absolute/)
  })
})
