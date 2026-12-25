/** gestures — two fingers on a phone, ctrl + wheel (a trackpad pinch) on a computer. Everything else is plain scrolling. */
import type { DocumentView } from './document-view.js'

function middleOf(touches: TouchList, box: DOMRect): { readonly x: number; readonly y: number; readonly span: number } | null {
  const a = touches[0]
  const b = touches[1]
  if (a === undefined || b === undefined) return null
  return {
    x: (a.clientX + b.clientX) / 2 - box.left,
    y: (a.clientY + b.clientY) / 2 - box.top,
    span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  }
}

export function listenForPinch(scroller: HTMLElement, view: () => DocumentView | null): void {
  let start: { readonly span: number; readonly zoom: number } | null = null
  scroller.addEventListener('touchstart', (event) => {
    const current = view()
    const at = event.touches.length === 2 ? middleOf(event.touches, scroller.getBoundingClientRect()) : null
    start = at === null || current === null || at.span < 1 ? null : { span: at.span, zoom: current.currentZoom }
  })
  scroller.addEventListener(
    'touchmove',
    (event) => {
      const at = event.touches.length === 2 ? middleOf(event.touches, scroller.getBoundingClientRect()) : null
      if (start === null || at === null) return
      event.preventDefault()
      view()?.zoomTo((start.zoom * at.span) / start.span, at.x, at.y)
    },
    { passive: false },
  )
  const stop = (): void => {
    start = null
  }
  scroller.addEventListener('touchend', stop)
  scroller.addEventListener('touchcancel', stop)
  // iOS scales the whole page on its own pinch event, whatever the viewport tag says.
  document.addEventListener('gesturestart', (event) => event.preventDefault())
  scroller.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      const box = scroller.getBoundingClientRect()
      const current = view()
      current?.zoomTo(current.currentZoom * Math.exp(-event.deltaY / 200), event.clientX - box.left, event.clientY - box.top)
    },
    { passive: false },
  )
}
