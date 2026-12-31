/**
 * KitRemotePad — the TV remote of a device inside an app (planning#1696): the pad of the viewer's remote sheet, with
 * no sheet, title or scroll of its own.
 *
 * - "No layout" and "no remote" are said only after the hub answered. Loading and a failed read are states of their own.
 * - A held key stops repeating when the hub is lost, the app is not looked at, the pad goes or the device changes.
 * - The pad names no device and shows no error text of a read.
 */
import React, { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'

import { isForbiddenError } from '../auth/forbidden.js'
import { RemotePad, useRemoteReads } from '../components/remote/RemotePad.js'
import { RemoteNotice } from '../components/remote/RemoteNotice.js'
import { remotePadStatus, type RemotePadStatus } from '../components/remote/remote-pad-status.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useHasFeature, useMe } from '../data/use-me.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { SPACING } from '../theme/tokens.js'
import { useKitFrameActive } from './kit-frame.js'
import { usePageSeen } from './kit-on-screen.js'

export type KitRemotePadStatus = RemotePadStatus

export interface KitRemotePadProps {
  readonly deviceId: number
  /** The widest the pad grows, pt. Unsaid: 420 for the default pad, 320 for a saved layout. */
  readonly maxWidth?: number
  /** The room the app has for it, pt: the default pad draws what fits, down to the ring and one row. */
  readonly height?: number
  /** The app draws the power key itself. */
  readonly hidePower?: boolean
  /** Told at the start and on every change, to size or replace the pad. */
  readonly onStatusChange?: (status: KitRemotePadStatus) => void
}

export function KitRemotePad(props: KitRemotePadProps): React.JSX.Element {
  // One instance per device: no held key, failure or open picker crosses to the next one.
  return <Pad key={props.deviceId} {...props} />
}

function Pad({ deviceId, maxWidth, height, hidePower, onStatusChange }: KitRemotePadProps): React.JSX.Element {
  const frameActive = useKitFrameActive()
  const pageSeen = usePageSeen()
  const { state } = useConnection()
  const me = useMe()
  const canActuate = useCanActuate()
  const hasRemote = useHasFeature('device.remote')
  const reads = useRemoteReads(deviceId, true)
  const status = remotePadStatus({
    person: me.data !== undefined ? (canActuate && hasRemote ? 'allowed' : 'refused') : me.isError ? 'failed' : 'pending',
    commands: reads.commands.data,
    layout: reads.layout.data,
    errors: [reads.commands.error, reads.layout.error].filter((error) => error !== null),
    isForbidden: isForbiddenError,
  })

  const onStatus = useRef(onStatusChange)
  useEffect(() => {
    onStatus.current = onStatusChange
  })
  useEffect(() => {
    onStatus.current?.(status)
  }, [status])

  return (
    <View style={styles.pad} testID={`kit-remote-pad-${String(deviceId)}`}>
      {status === 'ready' ? (
        <RemotePad
          deviceId={deviceId}
          reads={reads}
          maxWidth={maxWidth}
          height={height}
          hidePower={hidePower}
          empty={null}
          halted={!frameActive || !pageSeen || state !== 'connected'}
        />
      ) : (
        <RemoteNotice
          status={status}
          onRetry={() => {
            if (me.isError) void me.refetch()
            void reads.commands.refetch()
            void reads.layout.refetch()
          }}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({ pad: { alignSelf: 'stretch', alignItems: 'center', gap: SPACING.md } })
