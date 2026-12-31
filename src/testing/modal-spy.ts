/**
 * The native modal window as far as a spec can see it (planning#1777): what `visible` said, when the component left the
 * tree, and iOS's `onDismiss`. A spec mocks `react-native` with {@link modalSpyModule}.
 */
import React from 'react'

interface Instance {
  visible: boolean
  onDismiss: (() => void) | undefined
}

export const modalSpy = { log: [] as string[], instances: new Set<Instance>() }

export function resetModalSpy(): void {
  modalSpy.log.length = 0
  modalSpy.instances.clear()
}

/** iOS says every closing window is gone. */
export function dismissClosedModals(): void {
  for (const instance of [...modalSpy.instances]) if (!instance.visible) instance.onDismiss?.()
}

interface SpyProps {
  readonly visible?: boolean
  readonly onDismiss?: () => void
  readonly children?: React.ReactNode
}

function Modal(props: SpyProps): React.ReactElement {
  const visible = props.visible !== false
  const self = React.useRef<Instance>({ visible, onDismiss: props.onDismiss })
  React.useEffect(() => {
    self.current.visible = visible
    self.current.onDismiss = props.onDismiss
  })
  React.useEffect(() => {
    const instance = self.current
    modalSpy.instances.add(instance)
    return () => {
      modalSpy.instances.delete(instance)
      modalSpy.log.push('unmount')
    }
  }, [])
  React.useEffect(() => void modalSpy.log.push(`visible:${String(visible)}`), [visible])
  return React.createElement('div', { 'data-testid': 'modal', 'data-visible': String(visible) }, props.children)
}

export async function modalSpyModule(importOriginal: <T>() => Promise<T>): Promise<typeof import('react-native')> {
  const actual = await importOriginal<typeof import('react-native')>()
  return { ...actual, Modal: Modal as unknown as typeof actual.Modal }
}
