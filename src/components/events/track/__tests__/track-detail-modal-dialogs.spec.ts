/**
 * Source guard for the dialogs a track opens from INSIDE its modal.
 *
 * `TrackDetailModal` is a RN `<Modal>`: on iOS its content lives in a view
 * controller PRESENTED over the root one. The confirm/prompt dialog is itself
 * a `<Modal>`, and the root `ConfirmProvider` presents it from the ROOT view
 * controller — which is already presenting the track modal, so UIKit refuses
 * the second presentation and the dialog never appears. The operator's report:
 * turning the debug flag on, the note prompt "does not show up" and the app
 * hangs there (2026-09-06, v1.0.449/450, exit `vanished`).
 *
 * The fix is structural, and it now lives in the frame instead of in each
 * caller: `SheetModal` mounts a `DialogHost` INSIDE its modal window, and the
 * top-most host draws the dialog (`ui/dialog-queue.ts`), so it is presented
 * from the presented controller for every sheet. This spec holds that shut;
 * it reads the source in the style of `track-detail-nav-wiring.spec.ts`. That
 * exactly one host draws, and that it is the sheet's, is asserted by mounting
 * in `ui/__tests__/confirm-surface.spec.ts`.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const read = (rel: string): string => readFileSync(join(SRC, rel), 'utf8')

/**
 * Modal windows that deliberately host no dialog. Each entry says why a dialog
 * raised from it is still drawn — "it is small" is not a reason.
 */
const NO_HOST: Readonly<Record<string, string>> = {
  // The dialog itself.
  'src/components/ui/DialogHost.tsx': 'is the dialog',
  // Menus: every choice closes the menu in the tick that acts on it, so a
  // host inside would be gone before it could draw. The dialog a choice
  // raises is presented by the surviving host, and presented AGAIN until it
  // is reported shown (`dialog-presentation.spec.ts`).
  'src/components/ui/AnchoredMenu.tsx': 'menu, closes with the choice',
  'src/components/camera/theater/PlaybackBarPopover.tsx': 'popover, closes with the choice',
  'src/components/camera/accessory-controls/control-atoms.tsx': 'option menu, closes with the choice',
}

const SCANNED_ROOTS = ['src', 'app', 'embed/src'] as const

function sourceFiles(dir: string): readonly string[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : sourceFiles(full)
    }
    return entry.name.endsWith('.tsx') ? [full] : []
  })
}

/** Imports `Modal` from react-native and renders one. */
function rendersNativeModal(src: string): boolean {
  const imports = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'react-native'/g
  let named = false
  for (const match of src.matchAll(imports)) {
    if (/(^|[\s,])Modal([\s,]|$)/.test(match[1] ?? '')) named = true
  }
  return named && /^\s*<Modal\b/m.test(src)
}

const hostsDialog = (src: string): boolean => /<DialogHost\b|<DialogWindow\b/.test(src)

describe('a modal window presents the dialogs raised while it is open', () => {
  it('SheetModal wraps its content in a DialogWindow, inside its Modal', () => {
    const src = read('components/ui/SheetModal.tsx')
    const modalAt = src.indexOf('<Modal\n')
    const windowAt = src.indexOf('<DialogWindow>{shell}</DialogWindow>')
    const closeAt = src.indexOf('</Modal>')
    expect(modalAt).toBeGreaterThan(-1)
    expect(windowAt).toBeGreaterThan(modalAt)
    expect(closeAt).toBeGreaterThan(windowAt)
  })

  it('only the provider mounts the ROOT host — it sits below every window host', () => {
    expect(read('components/ui/confirm.tsx')).toContain('<DialogHost root />')
    const others = SCANNED_ROOTS.flatMap((root) => sourceFiles(join(ROOT, root)))
      .map((file) => relative(ROOT, file))
      .filter((rel) => rel !== 'src/components/ui/confirm.tsx')
      .filter((rel) => readFileSync(join(ROOT, rel), 'utf8').includes('<DialogHost root'))
    expect(others).toEqual([])
  })

  it('TrackDetailModal opens in that frame and does not nest a second queue', () => {
    const src = read('components/events/track/TrackDetailModal.tsx')
    expect(src).toContain('<SheetModal')
    // A nested ConfirmProvider is a SECOND queue: a dialog asked through the
    // screen's hook would then be drawn by the root host, under the sheet.
    expect(src).not.toContain('ConfirmProvider')
  })

  it('every react-native Modal in the app hosts the dialog, or says why not', () => {
    const modals = SCANNED_ROOTS.flatMap((root) => sourceFiles(join(ROOT, root)))
      .filter((file) => rendersNativeModal(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file))
    // The scan found the windows it exists for; an empty scan proves nothing.
    expect(modals).toContain('src/components/ui/SheetModal.tsx')
    expect(modals).toContain('src/components/ui/AnchoredMenu.tsx')

    const unhosted = modals.filter(
      (rel) => !hostsDialog(readFileSync(join(ROOT, rel), 'utf8')) && !(rel in NO_HOST),
    )
    expect(unhosted).toEqual([])
  })

  it('keeps no stale exemption', () => {
    const stale = Object.keys(NO_HOST).filter((rel) => {
      let src: string
      try {
        src = readFileSync(join(ROOT, rel), 'utf8')
      } catch {
        return true
      }
      return !rendersNativeModal(src) || hostsDialog(src)
    })
    // DialogHost.tsx renders the host component itself, not a hosted window.
    expect(stale.filter((rel) => rel !== 'src/components/ui/DialogHost.tsx')).toEqual([])
  })
})
