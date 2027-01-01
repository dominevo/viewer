/**
 * jsdom lays nothing out: every box has no width. The Save / Discard slot reads the width of its one-pixel probe to tell
 * a shown part of a page from a hidden one (`save-slot.tsx`), so a probe is given the width a device lays it out with.
 * A spec hides one by defining `offsetWidth` on that node.
 */
if (typeof HTMLElement !== 'undefined') {
  const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement): number {
      if (this.dataset['testid'] === 'save-slot-probe') return 1
      const width: unknown = own?.get?.call(this)
      return typeof width === 'number' ? width : 0
    },
  })
}
