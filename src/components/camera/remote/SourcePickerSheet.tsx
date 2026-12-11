/**
 * The sources of a remote in the shared selector: Channels (number + name) and
 * Inputs (declared key sequences). A pick sends and closes; the selector owns
 * no state about the send — the caller shows a refusal.
 */
import React, { useMemo } from 'react'
import type { SelectorGroup, SelectorOption } from '@dominevo/ui-library/headless'
import { useTranslation } from 'react-i18next'
import { hapticTap } from '../../../lib/haptics.js'
import { Selector } from '../../ui/selector/index.js'
import { sourceSections, type RemoteSource } from './remote-layout.js'

export interface SourcePickerSheetProps {
  readonly sources: readonly RemoteSource[]
  /** The current source's name, when known. */
  readonly current: string | null
  readonly onPick: (source: RemoteSource) => void
  readonly onClose: () => void
}

function optionOf(source: RemoteSource): SelectorOption {
  return {
    value: source.id,
    label: source.kind === 'digits' ? `${source.number}  ${source.name}` : source.name,
  }
}

export function SourcePickerSheet({ sources, current, onPick, onClose }: SourcePickerSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const groups = useMemo((): readonly SelectorGroup[] => {
    const { channels, inputs } = sourceSections(sources)
    const all: readonly SelectorGroup[] = [
      { id: 'channels', title: t('v2.remote.sources.channels'), options: channels.map(optionOf) },
      { id: 'inputs', title: t('v2.remote.sources.inputs'), options: inputs.map(optionOf) },
    ]
    return all.filter((group) => group.options.length > 0)
  }, [sources, t])
  const active = current === null ? null : (sources.find((s) => s.name === current)?.id ?? null)
  return (
    <Selector
      kind="single"
      trigger="none"
      open
      label={t('v2.remote.sources.title')}
      groups={groups}
      value={active}
      testID="remote-source"
      onChange={(id) => {
        const source = sources.find((s) => s.id === id)
        if (source === undefined) return
        hapticTap()
        onPick(source)
      }}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    />
  )
}
