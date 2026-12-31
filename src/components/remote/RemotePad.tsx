/**
 * The body of a device's remote, shared by the viewer's sheet and the kit's `KitRemotePad`: the saved layout, a press
 * as `remote.sendCommand`, hold to repeat, the source picker and the failure text.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import type { UseQueryResult } from '@tanstack/react-query'
import { useMediaPlayerStatus } from '../../data/use-accessory-controls-ext.js'
import { remoteFailureText, useRemoteDescription, useRemoteLayout, useRemotePress } from '../../data/use-remote.js'
import type { RemoteDescription, RemoteLayout } from './remote-layout.js'
import { RemotePadView } from './RemotePadView.js'

export interface RemoteReads {
  readonly commands: UseQueryResult<RemoteDescription | null>
  readonly layout: UseQueryResult<RemoteLayout | null>
}

/** `strict`: a failed read is an error, not an empty answer. */
export function useRemoteReads(deviceId: number, strict = false): RemoteReads {
  return {
    commands: useRemoteDescription(deviceId, true, strict),
    layout: useRemoteLayout(deviceId, true, strict),
  }
}

export interface RemotePadProps {
  readonly deviceId: number
  readonly reads: RemoteReads
  readonly maxWidth?: number
  readonly height?: number
  readonly hidePower?: boolean
  /** What stands where there is no layout to draw. */
  readonly empty: React.ReactNode
  /** The pad is not looked at, or the hub is gone: nothing keeps repeating and the source picker closes. */
  readonly halted?: boolean
}

export function RemotePad({ deviceId, reads, maxWidth, height, hidePower, empty, halted = false }: RemotePadProps): React.JSX.Element {
  const { t } = useTranslation()
  const { press, selectSource, failure, detail, unanswered } = useRemotePress(deviceId)
  const status = useMediaPlayerStatus(deviceId, !halted)
  const commands = reads.commands.data
  const failureText =
    failure === null
      ? null
      : unanswered !== null
        ? t(unanswered)
        : remoteFailureText(t(`v2.remote.failure.${failure}`), detail)
  return (
    <RemotePadView
      layout={reads.layout.data ?? null}
      empty={empty}
      failureText={failureText}
      bound={new Set(commands?.roles ?? [])}
      names={commands?.names}
      maxWidth={maxWidth}
      height={height}
      hidePower={hidePower}
      sources={commands?.sources}
      currentSource={status.data?.source ?? null}
      onSelectSource={(name) => void selectSource(name)}
      onPress={press}
      halted={halted}
    />
  )
}
