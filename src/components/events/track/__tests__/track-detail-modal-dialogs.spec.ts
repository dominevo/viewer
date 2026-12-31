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
  // is reported shown — without end, and at once when the menu closes
  // (`dialog-presentation.spec.ts`).
  'src/components/ui/AnchoredMenu.tsx': 'menu, closes with the choice',
  'src/components/camera/theater/PlaybackBarPopover.tsx': 'popover, closes with the choice',
  'src/components/accessory-controls/control-atoms.tsx': 'option menu, closes with the choice',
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

/**
 * The names `Modal` goes by in a file: every binding a react-native import
 * gives it (`Modal`, `Modal as NativeModal`), and `<ns>.Modal` for a namespace
 * or default import of the package.
 */
function nativeModalNames(src: string): readonly string[] {
  const names: string[] = []
  const named = /import\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s+from\s+['"]react-native['"]/g
  for (const match of src.matchAll(named)) {
    for (const part of (match[1] ?? '').split(',')) {
      const binding = /^\s*(?:type\s+)?Modal(?:\s+as\s+([\w$]+))?\s*$/.exec(part)
      if (binding !== null) names.push(binding[1] ?? 'Modal')
    }
  }
  const whole = /import\s+(?:\*\s+as\s+)?([\w$]+)\s*(?:,\s*\{[^}]*\}\s*)?from\s+['"]react-native['"]/g
  for (const match of src.matchAll(whole)) {
    if (match[1] !== undefined && match[1] !== 'type') names.push(`${match[1]}.Modal`)
  }
  return names
}

/** Renders an `AppModal`, or imports `Modal` from react-native and renders one — at the start of a line or inline
 *  (`return <Modal`), under its own name or an alias. */
function rendersNativeModal(src: string): boolean {
  return /<AppModal(?![\w$.])/.test(src) || nativeModalNames(src).some((name) =>
    new RegExp(`<${name.replace(/[.$]/g, '\\$&')}(?![\\w$.])`).test(src),
  )
}

const hostsDialog = (src: string): boolean => /<DialogWindow\b/.test(src)

describe('a modal window presents the dialogs raised while it is open', () => {
  it('SheetModal wraps its content in a DialogWindow, inside its Modal', () => {
    const src = read('components/ui/SheetModal.tsx')
    const modalAt = src.indexOf('<AppModal\n')
    const windowAt = src.indexOf('<DialogWindow>{shell}</DialogWindow>')
    const closeAt = src.indexOf('</AppModal>')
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
      // The wrapper itself: its content, and the host inside it, are the caller's.
      .filter((file) => !file.endsWith('/AppModal.tsx') && rendersNativeModal(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file))
    // The scan found the windows it exists for; an empty scan proves nothing.
    expect(modals).toContain('src/components/ui/SheetModal.tsx')
    expect(modals).toContain('src/components/ui/AnchoredMenu.tsx')

    const unhosted = modals.filter(
      (rel) => !hostsDialog(readFileSync(join(ROOT, rel), 'utf8')) && !(rel in NO_HOST),
    )
    expect(unhosted).toEqual([])
  })

  it('sees a Modal however it is imported and wherever it is rendered', () => {
    const rn = (clause: string): string => `import ${clause} from 'react-native'\n`
    expect(rendersNativeModal(`${rn('{ Modal, View }')}  return (\n    <Modal visible>\n`)).toBe(true)
    expect(rendersNativeModal(`${rn('{ Modal }')}const x = () => { return <Modal visible /> }`)).toBe(true)
    expect(rendersNativeModal(`${rn('{ View, Modal as NativeModal }')}return <NativeModal />`)).toBe(true)
    expect(rendersNativeModal(`${rn('* as RN')}return <RN.Modal visible />`)).toBe(true)
    expect(rendersNativeModal(`${rn('ReactNative, { View }')}return <ReactNative.Modal />`)).toBe(true)
    // Not a window: the type only, another component, another package's Modal.
    expect(rendersNativeModal(`${rn('{ type ModalProps, View }')}return <View />`)).toBe(false)
    expect(rendersNativeModal(`${rn('{ Modal }')}return <ModalHeader />`)).toBe(false)
    expect(rendersNativeModal(`import { Modal } from './kit.js'\nreturn <Modal />`)).toBe(false)
  })

  it('a window wraps its content in a DialogWindow — never a bare host beside it', () => {
    // A bare `<DialogHost />` leaves the window's content at the depth of the
    // window below: a sheet opened from it would tie with this host.
    const bare = SCANNED_ROOTS.flatMap((root) => sourceFiles(join(ROOT, root)))
      .map((file) => relative(ROOT, file))
      .filter((rel) => rel !== 'src/components/ui/DialogHost.tsx')
      .filter((rel) => /<DialogHost\s*\/>/.test(readFileSync(join(ROOT, rel), 'utf8')))
    expect(bare).toEqual([])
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
