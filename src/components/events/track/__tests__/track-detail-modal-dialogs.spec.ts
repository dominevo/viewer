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
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(process.cwd(), 'src')
const read = (rel: string): string => readFileSync(join(SRC, rel), 'utf8')

describe('a sheet presents the dialogs raised while it is open', () => {
  it('SheetModal mounts a DialogHost inside its Modal window', () => {
    const src = read('components/ui/SheetModal.tsx')
    const modalAt = src.indexOf('<Modal\n')
    const hostAt = src.indexOf('<DialogHost />')
    const closeAt = src.indexOf('</Modal>')
    expect(modalAt).toBeGreaterThan(-1)
    expect(hostAt).toBeGreaterThan(modalAt)
    expect(closeAt).toBeGreaterThan(hostAt)
  })

  it('only the provider mounts the ROOT host — it sits below every window host', () => {
    expect(read('components/ui/confirm.tsx')).toContain('<DialogHost root />')
    expect(read('components/ui/SheetModal.tsx')).not.toContain('<DialogHost root')
  })

  it('TrackDetailModal opens in that frame and does not nest a second queue', () => {
    const src = read('components/events/track/TrackDetailModal.tsx')
    expect(src).toContain('<SheetModal')
    // A nested ConfirmProvider is a SECOND queue: a dialog asked through the
    // screen's hook would then be drawn by the root host, under the sheet.
    expect(src).not.toContain('ConfirmProvider')
  })

  it('every raw content Modal mounts a DialogHost of its own', () => {
    for (const rel of [
      'components/camera/theater/ClipExportModal.tsx',
      'components/camera/clips/ClipStageView.tsx',
      'components/notifications/CustomZoneField.tsx',
      'components/faces/IdentityAuditModal.tsx',
      'components/faces/AnalyzeGroupCard.tsx',
      'components/media/MediaViewerModal.tsx',
    ]) {
      const src = read(rel)
      const hostAt = src.indexOf('<DialogHost />')
      expect(hostAt, rel).toBeGreaterThan(src.indexOf('<Modal'))
      expect(src.indexOf('</Modal>'), rel).toBeGreaterThan(hostAt)
    }
  })
})
