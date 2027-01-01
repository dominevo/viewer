/**
 * Specs press a dialog's button in the tick it appears, which no finger does: without this every one of them would have
 * to wait out the hold. The hold itself is proven by `dialog-input-hold.spec.ts`, which takes the real module back with
 * `vi.unmock`.
 */
import { vi } from 'vitest'

vi.mock('../components/ui/dialog-input-hold.js', () => ({ DIALOG_INPUT_HOLD_MS: 0 }))
