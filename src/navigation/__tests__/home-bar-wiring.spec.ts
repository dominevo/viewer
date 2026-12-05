import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8')

describe('the top bar wiring (#691)', () => {
  const tabs = read('navigation/TabsNavigator.tsx')

  it('the frame, not the tab navigator, draws the root bar and tells the screens the inset is spent', () => {
    expect(tabs).not.toMatch(/HomeBar/)
    const frame = read('shell/ShellFrame.tsx')
    expect(frame).toMatch(/<ShellTopBar/)
    expect(frame).toMatch(/TopInsetSpentContext\.Provider value=\{insetSpent\}/)
    expect(read('apps/ShellLayout.tsx')).toMatch(/<ShellFrame overlays=\{overlays\}>/)
  })

  it('the bottom capsule gives up the Activity centre only while the bar carries it', () => {
    expect(tabs).not.toMatch(/BottomNavBar/)
    expect(read('shell/ShellBottomBar.tsx').match(/chrome=\{barKindForPath\(pathname\) === "home" \? "nav" : "full"\}/g)).toHaveLength(1)
    expect(read('navigation/BottomNavBar.tsx')).toMatch(/chrome = 'full'/)
  })

  it('a header below the bar reads the shared top inset instead of spending its own', () => {
    const scope = read('components/ui/ScopeBar.tsx')
    expect(scope).toMatch(/useScreenTopInset\(\)/)
    expect(scope).not.toMatch(/insets\.top/)
    // The section toolbar sits UNDER the one shell bar, which spent the inset: it never reads it.
    for (const rel of ['components/ScreenHeader.tsx', 'components/ui/ScreenToolbar.tsx']) {
      expect(read(rel), rel).not.toMatch(/insets\.top/)
    }
  })

  it('a tab page draws no header of its own under the home bar (#707)', () => {
    for (const rel of ['screens/CamerasScreen.tsx', 'screens/GridsScreen.tsx']) {
      expect(read(rel), rel).not.toMatch(/<ScreenHeader/)
    }
  })

  it('ScreenHeader is the page toolbar, writes nothing into the bar and carries no ☰', () => {
    const header = read('components/ScreenHeader.tsx')
    expect(header).toMatch(/<ScreenToolbar/)
    expect(header).not.toMatch(/useShellHeader|HeaderMenuButton/)
    expect(read('shell/viewer-app.ts')).toMatch(/barKindForPath\(pathname\) === "inner"/)
  })

  it('the camera screen stays bar-less: no home bar, no header menu in it', () => {
    const camera = read('screens/CameraDetailScreen.tsx')
    expect(camera).not.toMatch(/HomeBar|ShellTopBar|HeaderMenuButton/)
  })

  it('the shell has no search: neither the bar nor the store carries one', () => {
    const bar = read('shell/ShellTopBar.tsx')
    expect(bar).not.toMatch(/Search/)
    expect(read('apps/app-store.ts')).not.toMatch(/SearchFocus|openDrawerSearch/)
  })
})
