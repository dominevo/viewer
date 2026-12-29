/**
 * mouse-drag-scroll — the left button on a scroll box, as a finger (planning#1722). Browser only.
 *
 * react-native-web scrolls a list for a finger and a wheel and does nothing for a mouse button. This moves the box by
 * hand and tells its owner what a phone tells it: drag begin, drag end, glide begin, glide end. The timeline's
 * scrub then owns the one seek, exactly as on a phone. A finger never comes here: the browser scrolls for it as before.
 *
 * One rule for a glide: whatever else moves the list, or takes its box away, ends it as ABANDONED. The owner then closes
 * the gesture and seeks nowhere.
 */

/** Travel before a press becomes a drag; less is a click on whatever is under it. */
const DRAG_SLOP_PX = 4
/** The release speed is read over this much of the end of the drag. */
const RELEASE_WINDOW_MS = 100
/** React Native's `decelerationRate="normal"`: what is left of the speed after one millisecond. */
const DECELERATION_PER_MS = 0.998
/** Slower than this at the release, the list stays where the hand left it. Same line as the end of the fine drag. */
const GLIDE_FROM_PX_PER_MS = 0.24
const GLIDE_STOP_PX_PER_MS = 0.03

/** The box rounds what it is given; more than this is a move of somebody else. */
const FOREIGN_MOVE_PX = 1

const LEFT_BUTTON = 0
const LEFT_BUTTON_HELD = 1

export interface PointerSample {
  readonly y: number
  readonly atMs: number
}

/** Speed of the hand at the release, px per ms. A hand that stopped before letting go has none. */
export function releaseSpeed(samples: readonly PointerSample[], releasedAtMs: number): number {
  const recent = samples.filter((sample) => releasedAtMs - sample.atMs <= RELEASE_WINDOW_MS)
  const first = recent[0]
  const last = recent[recent.length - 1]
  if (first === undefined || last === undefined || releasedAtMs <= first.atMs) return 0
  return (last.y - first.y) / (releasedAtMs - first.atMs)
}

export interface GlideStep {
  readonly travelPx: number
  readonly speed: number
}

export function glideStep(speed: number, elapsedMs: number): GlideStep {
  const next = speed * DECELERATION_PER_MS ** elapsedMs
  return { travelPx: (next - speed) / Math.log(DECELERATION_PER_MS), speed: next }
}

export interface MouseDragHandlers {
  readonly onDragBegin: () => void
  readonly onDragEnd: () => void
  readonly onGlideBegin: () => void
  readonly onGlideEnd: () => void
  /** Something else took the list during a drag or a glide. Neither `onDragEnd` nor `onGlideEnd` follows. */
  readonly onAbandon: () => void
  /** The button came up after a press on the list, moved or not. */
  readonly onPressEnd: () => void
}

export interface MouseDragScroll {
  /**
   * The app put the list at `offset` itself. `samePlace`: only the scale changed, so a glide goes on from there. Any
   * other move abandons it. A hand that holds the list goes on from there in both cases.
   */
  readonly listMoved: (offset: number, samePlace: boolean) => void
  readonly abandonGlide: () => void
  readonly detach: () => void
}

interface Press {
  readonly pointerId: number
  readonly lastY: number
  readonly startY: number
  readonly dragging: boolean
  readonly samples: readonly PointerSample[]
}

export function attachMouseDragScroll(node: HTMLElement, handlers: MouseDragHandlers): MouseDragScroll {
  let press: Press | null = null
  let glide: { readonly frame: number } | null = null
  // The box rounds what it is given; the hand's own position does not lose the fractions.
  let position = 0
  /** What the box made of the last `position`: elsewhere at the next frame, somebody else has scrolled it. */
  let placed = 0
  let swallowClick = false
  node.style.cursor = 'grab'

  const room = (): number => (node.clientHeight === 0 ? 0 : Math.max(0, node.scrollHeight - node.clientHeight))

  const moveTo = (next: number): boolean => {
    position = Math.min(room(), Math.max(0, next))
    node.scrollTop = position
    placed = node.scrollTop
    return position === next
  }

  const endGlide = (): void => {
    if (glide === null) return
    cancelAnimationFrame(glide.frame)
    glide = null
    handlers.onGlideEnd()
  }

  /** Caught by the hand: the drag that begins takes the gesture over, so nothing has ended yet. */
  const cancelGlideSilently = (): void => {
    if (glide !== null) cancelAnimationFrame(glide.frame)
    glide = null
  }

  const abandonGlide = (): void => {
    if (glide === null) return
    cancelGlideSilently()
    handlers.onAbandon()
  }

  const startGlide = (from: number): void => {
    let speed = from
    let lastMs = performance.now()
    const frame = (): void => {
      // A hidden list has no room and reads 0, which is the live edge.
      if (room() === 0 || Math.abs(node.scrollTop - placed) > FOREIGN_MOVE_PX) {
        abandonGlide()
        return
      }
      const now = performance.now()
      const step = glideStep(speed, Math.max(0, now - lastMs))
      lastMs = now
      speed = step.speed
      const free = moveTo(position + step.travelPx)
      if (!free || Math.abs(speed) < GLIDE_STOP_PX_PER_MS) {
        endGlide()
        return
      }
      glide = { frame: requestAnimationFrame(frame) }
    }
    glide = { frame: requestAnimationFrame(frame) }
    handlers.onGlideBegin()
  }

  const beginDrag = (from: Press, y: number): void => {
    press = { ...from, dragging: true, lastY: y, samples: [{ y, atMs: performance.now() }] }
    position = node.scrollTop
    node.style.cursor = 'grabbing'
    // Keeps the drag, and its cursor, when the pointer leaves the box or the window.
    if (node.isConnected) node.setPointerCapture(from.pointerId)
    window.getSelection()?.removeAllRanges()
    handlers.onDragBegin()
  }

  const endPress = (mayGlide: boolean): void => {
    const ended = press
    if (ended === null) return
    press = null
    node.style.cursor = 'grab'
    if (ended.dragging) {
      swallowClick = true
      // The click of this release comes in the same turn, or not at all when the button came up elsewhere.
      setTimeout(() => { swallowClick = false }, 0)
      if (node.hasPointerCapture(ended.pointerId)) node.releasePointerCapture(ended.pointerId)
      if (room() === 0) {
        handlers.onAbandon()
        return
      }
      handlers.onDragEnd()
      const speed = mayGlide ? releaseSpeed(ended.samples, performance.now()) : 0
      if (Math.abs(speed) >= GLIDE_FROM_PX_PER_MS) startGlide(-speed)
    }
    handlers.onPressEnd()
  }

  const onPointerDown = (event: PointerEvent): void => {
    // Control and the left button is the context menu on a Mac.
    if (event.pointerType !== 'mouse' || event.button !== LEFT_BUTTON || event.ctrlKey) return
    endPress(false)
    const caught = glide !== null
    const pressed: Press = { pointerId: event.pointerId, startY: event.clientY, lastY: event.clientY, dragging: false, samples: [] }
    press = pressed
    // A press on a gliding list catches it, and is no click.
    if (caught) {
      cancelGlideSilently()
      beginDrag(pressed, event.clientY)
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (press === null || event.pointerId !== press.pointerId) return
    // The button came up where no event could reach us.
    if ((event.buttons & LEFT_BUTTON_HELD) === 0) {
      endPress(false)
      return
    }
    if (!press.dragging) {
      if (Math.abs(event.clientY - press.startY) > DRAG_SLOP_PX) beginDrag(press, event.clientY)
      return
    }
    const now = performance.now()
    moveTo(position - (event.clientY - press.lastY))
    press = {
      ...press,
      lastY: event.clientY,
      samples: [...press.samples.filter((sample) => now - sample.atMs <= RELEASE_WINDOW_MS), { y: event.clientY, atMs: now }],
    }
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (press !== null && event.pointerId === press.pointerId) endPress(true)
  }
  const onPointerLost = (event: PointerEvent): void => {
    if (press !== null && event.pointerId === press.pointerId) endPress(false)
  }
  const onBlur = (): void => endPress(false)
  const onClick = (event: MouseEvent): void => {
    if (!swallowClick) return
    swallowClick = false
    event.preventDefault()
    event.stopPropagation()
  }
  /** No text is selected and no picture is picked up while the button is down on the list. */
  const refuseWhilePressed = (event: Event): void => {
    if (press !== null) event.preventDefault()
  }

  node.addEventListener('pointerdown', onPointerDown)
  node.addEventListener('click', onClick, true)
  node.addEventListener('dragstart', refuseWhilePressed)
  document.addEventListener('selectstart', refuseWhilePressed)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerLost)
  window.addEventListener('blur', onBlur)

  return {
    listMoved: (offset, samePlace) => {
      if (!samePlace) abandonGlide()
      position = offset
      placed = offset
    },
    abandonGlide,
    detach: () => {
      const dragging = press?.dragging === true
      press = null
      if (dragging) handlers.onAbandon()
      abandonGlide()
      node.style.cursor = ''
      node.removeEventListener('pointerdown', onPointerDown)
      node.removeEventListener('click', onClick, true)
      node.removeEventListener('dragstart', refuseWhilePressed)
      document.removeEventListener('selectstart', refuseWhilePressed)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerLost)
      window.removeEventListener('blur', onBlur)
    },
  }
}
