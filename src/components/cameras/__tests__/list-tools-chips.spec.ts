/**
 * Appearance and Edit list are the LAST two chips of the Cameras filter row
 * (planning#1201), not a menu behind a header button.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
const bar = readFileSync(here('../CameraLocationBar.tsx'), 'utf8')
const screen = readFileSync(here('../../../screens/CamerasScreen.tsx'), 'utf8')

describe('Cameras list tools', () => {
  it('the header carries no list-options menu button any more', () => {
    expect(existsSync(here('../useCamerasListMenu.tsx'))).toBe(false)
    expect(screen).not.toContain('useCamerasListMenu')
    expect(screen).not.toMatch(/<ScreenHeader[^>]*actions=/)
  })

  it('the filter row ends with a labelled Appearance chip then a labelled Edit list chip', () => {
    const appearance = bar.indexOf("t('v2.cameras.appearance')")
    const editList = bar.indexOf("t('v2.cameras.editList')")
    expect(appearance).toBeGreaterThan(bar.indexOf("t('v2.cameras.reelFilter'"))
    expect(editList).toBeGreaterThan(appearance)
    expect(bar).not.toContain('iconOnly')
    expect(bar).toContain('onPress={onAppearance}')
    expect(bar).toContain('onPress={onEditList}')
  })

  it('the chips do what the menu items did', () => {
    expect(screen).toContain('onAppearance={() => setDisplayOpen(true)}')
    expect(screen).toContain("onEditList={state === 'connected' ? () => router.push('/settings/cameras') : undefined}")
  })
})
