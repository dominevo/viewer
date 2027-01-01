/**
 * AppModal — React Native's `Modal`, and the only place that draws it (planning#1786).
 *
 * On iOS a Modal hidden before its controller was presented never gets `onDismiss`, so `Modal.js` keeps the host view
 * mounted: empty, full screen, taking every touch. With no `onDismiss` after `MODAL_HOST_DROP_MS`, the host is taken out
 * of the tree and `onDismiss` is called in its place, once per closing. A visible Modal is never taken out.
 * Android and web get the `Modal` as it is.
 */
import React, { useState } from 'react'
import { Modal, Platform, type ModalProps } from 'react-native'

import { log } from '../../lib/logger.js'
import { useClosedSignal } from './modal-close.js'
import { ModalSurface } from './save-slot.js'

/**
 * How long a closing host waits for iOS. Longer than `MODAL_DISMISS_SETTLE_MS`: a real dismissal was reported after
 * 520 ms, and after 900 ms for a window closed while it was still being presented (simulator, planning#1786), and a host
 * taken out before that would cut the animation.
 */
export const MODAL_HOST_DROP_MS = 1500

export interface AppModalProps extends ModalProps {
  /** Which modal, for the log line. A fixed word or a test id: nothing about the user. */
  readonly name: string
}

export function AppModal({ name, visible = true, onDismiss, children, ...rest }: AppModalProps): React.ReactElement | null {
  const ios = Platform.OS === 'ios'
  const [dropped, setDropped] = useState(false)
  if (dropped && visible) setDropped(false)
  const dismissed = useClosedSignal(ios && visible, (timedOut) => {
    if (timedOut) {
      log.warn('ui:modal', 'native host dropped: iOS reported no dismissal', { name })
      setDropped(true)
    }
    onDismiss?.()
  }, MODAL_HOST_DROP_MS)
  if (dropped && !visible) return null
  return (
    <Modal {...rest} visible={visible} onDismiss={ios ? dismissed : onDismiss}>
      <ModalSurface>{children}</ModalSurface>
    </Modal>
  )
}
