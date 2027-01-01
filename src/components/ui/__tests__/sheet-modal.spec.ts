/**
 * @vitest-environment jsdom
 *
 * SheetModal — the one frame every sheet-style modal opens in. On the web (the
 * PWA, any window width) it is a CENTRED dialog; on a phone it stays a bottom
 * sheet. Asserted on the DOM react-native-web renders, both branches.
 */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement, useEffect, useRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Pressable, Text, TextInput } from 'react-native'

import { clampDrag, dragScrimFactor, isSheetDragTouch, shouldCloseOnRelease } from '../sheet-drag.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import {
  DIALOG_MAX_WIDTH,
  SheetModal,
  cardTranslateY,
  scrimOpacity,
  sheetAnimation,
  sheetBackdropStyle,
  sheetHeightCap,
  sheetPresentation,
} from '../SheetModal.js'

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

/** What the RN-web trap does: a CHILD effect focuses the header button, which runs before the card's own. */
function FocusesItself(): ReturnType<typeof createElement> {
  const ref = useRef<HTMLElement | null>(null)
  useEffect(() => {
    document.getElementById('self-focused')?.focus()
  }, [])
  return createElement(
    'button',
    { id: 'self-focused', ref, type: 'button' },
    'Select all',
  )
}

function mount(onClose: () => void, onBackdropPress?: () => void, extra: Record<string, unknown> = {}, child?: ReturnType<typeof createElement>) {
  return render(
    createElement(
      SheetModal,
      {
        visible: true,
        onClose,
        ...(onBackdropPress === undefined ? {} : { onBackdropPress }),
        backdropLabel: 'close-backdrop',
        testID: 'sheet-card',
        ...extra,
        sheetStyle: { maxHeight: '80%', borderTopLeftRadius: 12, borderTopRightRadius: 12 },
        children: child ?? createElement(
          Pressable,
          { accessibilityRole: 'button', accessibilityLabel: 'first-control', onPress: () => undefined },
          createElement(Text, null, 'Done'),
        ),
      },
    ),
  )
}

/**
 * react-native-web marks a modal ACTIVE (Esc handler, focus trap) when its
 * open animation ends — an event jsdom never fires on its own. Each ancestor
 * gets one; only the animated container (target === currentTarget) acts.
 */
function finishOpenAnimation(from: HTMLElement): void {
  act(() => {
    for (let el: HTMLElement | null = from; el !== null; el = el.parentElement) {
      // jsdom has no AnimationEvent, so React listens on the prefixed name.
      el.dispatchEvent(new Event('animationend', { bubbles: true }))
      el.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }))
    }
  })
}

describe('sheetPresentation — the one switch', () => {
  it('is a dialog on the web and a sheet on a phone', () => {
    expect(sheetPresentation('web')).toBe('dialog')
    expect(sheetPresentation('ios')).toBe('sheet')
    expect(sheetPresentation('android')).toBe('sheet')
  })

  it('centres a dialog and bottom-aligns a sheet, fading one and sliding the other', () => {
    expect(sheetBackdropStyle('dialog')).toMatchObject({ justifyContent: 'center', alignItems: 'center' })
    expect(sheetBackdropStyle('sheet')).toMatchObject({ justifyContent: 'flex-end' })
    expect(sheetAnimation('dialog')).toBe('fade')
    expect(sheetAnimation('sheet')).toBe('none')
  })
})

describe('SheetModal on the web', () => {
  it('renders a centred, bounded dialog with every corner rounded', () => {
    setTestPlatform('web')
    mount(vi.fn())
    const card = screen.getByTestId('sheet-card')
    expect(card.getAttribute('role')).toBe('dialog')
    expect(card.getAttribute('aria-modal')).toBe('true')
    const style = getComputedStyle(card)
    expect(style.maxWidth).toBe(`${DIALOG_MAX_WIDTH}px`)
    expect(style.maxHeight).toBe('90%')
    expect(style.width).toBe('100%')
    expect(style.borderBottomLeftRadius).toBe('12px')
    expect(style.borderBottomRightRadius).toBe('12px')
    expect(style.overflowY).toBe('hidden')
    const backdrop = card.parentElement
    expect(backdrop).not.toBeNull()
    expect(getComputedStyle(backdrop as HTMLElement).justifyContent).toBe('center')
  })

  it('closes on Escape', () => {
    setTestPlatform('web')
    const onClose = vi.fn()
    mount(onClose)
    finishOpenAnimation(screen.getByTestId('sheet-card'))
    act(() => {
      fireEvent.keyUp(document, { key: 'Escape' })
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('puts focus on the dialog own control, never on the backdrop', () => {
    setTestPlatform('web')
    mount(vi.fn())
    finishOpenAnimation(screen.getByTestId('sheet-card'))
    expect(screen.getByTestId('sheet-card').contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('first-control')
    expect(screen.getByLabelText('close-backdrop').getAttribute('tabindex')).toBe('-1')
  })

  it('focusDialog: the dialog itself holds initial focus, whatever the trap focused first', () => {
    setTestPlatform('web')
    mount(vi.fn(), undefined, { focusDialog: true, dialogLabel: 'Choose devices' }, createElement(FocusesItself))
    finishOpenAnimation(screen.getByTestId('sheet-card'))
    const dialog = screen.getByTestId('sheet-card')
    expect(document.activeElement).toBe(dialog)
    expect(dialog?.getAttribute('aria-label')).toBe('Choose devices')
  })

  it('focusDialog: an autofocused search input keeps the focus', () => {
    setTestPlatform('web')
    mount(vi.fn(), undefined, { focusDialog: true }, createElement(TextInput, { autoFocus: true, accessibilityLabel: 'search' }))
    finishOpenAnimation(screen.getByTestId('sheet-card'))
    expect(document.activeElement).toBe(screen.getByLabelText('search'))
  })

  it('focusDialog: once the trap initial focus is corrected, a later programmatic focus on a button is NOT pulled back', () => {
    setTestPlatform('web')
    mount(vi.fn(), undefined, { focusDialog: true }, createElement(FocusesItself))
    finishOpenAnimation(screen.getByTestId('sheet-card'))
    expect(document.activeElement).toBe(screen.getByTestId('sheet-card'))
    const button = document.getElementById('self-focused')
    expect(button).not.toBeNull()
    act(() => {
      button?.focus()
    })
    expect(document.activeElement).toBe(button)
  })

  it('focusDialog: an autofocused textarea keeps the focus', () => {
    setTestPlatform('web')
    mount(vi.fn(), undefined, { focusDialog: true }, createElement(TextInput, { autoFocus: true, multiline: true, accessibilityLabel: 'notes' }))
    finishOpenAnimation(screen.getByTestId('sheet-card'))
    expect(document.activeElement).toBe(screen.getByLabelText('notes'))
    expect(document.activeElement?.tagName).toBe('TEXTAREA')
  })

  it('without focusDialog the dialog is not the focus', () => {
    setTestPlatform('web')
    mount(vi.fn())
    finishOpenAnimation(screen.getByTestId('sheet-card'))
    expect(document.activeElement).not.toBe(screen.getByTestId('sheet-card'))
  })

  it('a backdrop tap still closes it', () => {
    setTestPlatform('web')
    const onClose = vi.fn()
    mount(onClose)
    fireEvent.click(screen.getByLabelText('close-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('SheetModal on a phone', () => {
  it('stays a bottom sheet: no dialog role, the caller card style verbatim', () => {
    setTestPlatform('ios')
    const onBackdrop = vi.fn()
    mount(vi.fn(), onBackdrop)
    const card = screen.getByTestId('sheet-card')
    expect(card.getAttribute('role')).toBeNull()
    const style = getComputedStyle(card)
    expect(style.maxHeight).toBe('80%')
    expect(style.maxWidth).not.toBe(`${DIALOG_MAX_WIDTH}px`)
    const aligned: string[] = []
    for (let el = card.parentElement; el !== null; el = el.parentElement) aligned.push(getComputedStyle(el).justifyContent)
    expect(aligned).toContain('flex-end')
    fireEvent.click(screen.getByLabelText('close-backdrop'))
    expect(onBackdrop).toHaveBeenCalledTimes(1)
  })
})

describe('a phone sheet never grows under the status bar', () => {
  it('a card with no height of its own takes at most 85 % of the window: a tall phone, a small one, a landscape one', () => {
    expect([[844, 47], [568, 20], [390, 0]].map(([height, inset]) => sheetHeightCap({ padding: 8 }, height ?? 0, inset ?? 0)?.maxHeight)).toEqual([717, 483, 332])
  })

  it('and never reaches under the status bar where that leaves less than the share', () => {
    const cap = sheetHeightCap({ padding: 8 }, 300, 59)?.maxHeight
    expect(cap).toBeLessThan(300 - 59)
  })

  it('a caller that sets its own height keeps it, also inside a style list', () => {
    expect(sheetHeightCap([{ padding: 8 }, { maxHeight: '80%' }], 800, 59)).toBeNull()
    expect(sheetHeightCap({ height: '100%' }, 800, 59)).toBeNull()
  })

  it('the frame applies it to the card', () => {
    setTestPlatform('ios')
    // jsdom reports a window of height 0.
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800)
    act(() => { window.dispatchEvent(new Event('resize')) })
    render(createElement(SheetModal, { visible: true, onClose: vi.fn(), testID: 'tall-card', sheetStyle: { padding: 8 }, children: createElement(Text, null, 'x') }))
    expect(getComputedStyle(screen.getByTestId('tall-card')).maxHeight).toMatch(/px$/)
  })
})

describe('no bottom sheet bypasses the frame', () => {
  /**
   * A `<Modal animationType="slide">` written by hand is a bottom sheet the web
   * switch cannot reach. These are the full-screen surfaces that slide in on a
   * phone and are not sheets — everything else opens through `SheetModal`.
   */
  const FULL_SCREEN_SLIDES = [
    'src/components/camera/clips/ClipStageView.tsx',
    'src/components/media/MediaViewerModal.tsx',
    'src/plugins/KitPhotoCapture.tsx',
  ]

  it('every hand-written sliding Modal is a full-screen surface', () => {
    const root = process.cwd()
    const out = execFileSync('grep', ['-rl', '--include=*.tsx', 'animationType="slide"', join(root, 'src')], {
      encoding: 'utf8',
    })
    const files = out
      .split('\n')
      .filter((line) => line.length > 0 && !line.includes('__tests__'))
      .map((line) => line.slice(root.length + 1))
      .sort()
    expect(files).toEqual([...FULL_SCREEN_SLIDES].sort())
  })
})

describe('SheetModal — the backdrop fades in place', () => {
  it('opacity follows the open progress, the card carries the travel', () => {
    expect(scrimOpacity(0)).toBe(0)
    expect(scrimOpacity(0.4)).toBe(0.4)
    expect(cardTranslateY(1, 600)).toBe(0)
    expect(cardTranslateY(0, 600)).toBe(600)
    expect(cardTranslateY(0.5, 600)).toBe(300)
  })

  it('on a phone the backdrop layer has no transform and the Modal does not slide', () => {
    setTestPlatform('ios')
    mount(() => undefined)
    const scrim = screen.getByTestId('sheet-card-scrim')
    expect(scrim.style.transform).toBeFalsy()
    expect(scrim.style.opacity).not.toBe('')
  })
})

describe('sheet drag-to-close', () => {
  it('closes past 30% of the card or on a fling, otherwise springs back', () => {
    expect(shouldCloseOnRelease(100, 0, 500)).toBe(false)
    expect(shouldCloseOnRelease(151, 0, 500)).toBe(true)
    expect(shouldCloseOnRelease(10, 900, 500)).toBe(true)
    expect(shouldCloseOnRelease(10, 799, 500)).toBe(false)
  })
  it('the card only follows downwards; the backdrop fades with the drag', () => {
    expect(clampDrag(-30)).toBe(0)
    expect(clampDrag(42)).toBe(42)
    expect(dragScrimFactor(0, 500)).toBe(1)
    expect(dragScrimFactor(250, 500)).toBe(0.5)
    expect(dragScrimFactor(900, 500)).toBe(0)
  })
})

describe('a pinch never drags the sheet (#564)', () => {
  // A camera zoomed with two fingers inside a sheet moved the sheet: the close
  // drag read only the first finger and activated on its downward drift.
  it('only ONE finger is a close drag', () => {
    expect(isSheetDragTouch(1)).toBe(true)
    expect(isSheetDragTouch(2)).toBe(false)
    expect(isSheetDragTouch(3)).toBe(false)
  })
  it('the gesture caps its pointers and fails as soon as a second finger lands', () => {
    const src = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'SheetModal.tsx'), 'utf8')
    const drag = src.slice(src.indexOf('const closeDrag = Gesture.Pan()'), src.indexOf('.onUpdate('))
    expect(drag).toContain('.maxPointers(1)')
    expect(drag.match(/if \(!isSheetDragTouch\(e\.numberOfTouches\)\)/g)?.length).toBe(2)
  })
})
