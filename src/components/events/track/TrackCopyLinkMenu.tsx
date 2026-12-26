/**
 * TrackCopyLinkMenu — the choice behind "Copy link" on the track detail:
 * the app link (opens the Dominevo app) or the public link (the hub's public
 * web viewer). The public entry is disabled with its reason when the hub has no
 * public address, and says it is checking while the hub has not answered.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { Globe, Smartphone } from '../../../lib/icons.js'
import { useHubPublicEndpoint } from '../../../data/use-hub-public-endpoint.js'
import type { AnchorRect } from '../../ui/dropdown-placement.js'
import { RowsMenu, type RowsMenuItem } from '../../ui/RowsMenu.js'

export const TRACK_COPY_APP_LINK_TEST_ID = 'track-copy-app-link'
export const TRACK_COPY_PUBLIC_LINK_TEST_ID = 'track-copy-public-link'

export interface TrackCopyLinkMenuProps {
  readonly visible: boolean
  readonly anchor: AnchorRect | null
  readonly onClose: () => void
  readonly onCopyApp: () => void
  /** Receives the hub's public address. */
  readonly onCopyPublic: (publicEndpoint: string) => void
}

export function TrackCopyLinkMenu(props: TrackCopyLinkMenuProps): React.JSX.Element | null {
  if (!props.visible) return null
  return <OpenMenu {...props} />
}

function OpenMenu({ anchor, onClose, onCopyApp, onCopyPublic }: TrackCopyLinkMenuProps): React.JSX.Element {
  const { t } = useTranslation()
  const endpoint = useHubPublicEndpoint(true)
  const reason =
    endpoint.status === 'pending'
      ? t('v2.tracks.publicLinkPending', 'Checking…')
      : endpoint.status === 'absent'
        ? t('v2.tracks.publicLinkAbsent', 'No public address set on the hub')
        : undefined
  const rows: readonly RowsMenuItem[] = [
    {
      id: 'app',
      testID: TRACK_COPY_APP_LINK_TEST_ID,
      icon: Smartphone,
      label: t('v2.tracks.appLink', 'App link'),
      onPress: onCopyApp,
    },
    ...(endpoint.status === 'unavailable'
      ? []
      : [
          {
            id: 'public',
            testID: TRACK_COPY_PUBLIC_LINK_TEST_ID,
            icon: Globe,
            label: t('v2.tracks.publicLink', 'Public link'),
            description: reason,
            disabled: endpoint.status !== 'present',
            onPress: () => {
              if (endpoint.status === 'present') onCopyPublic(endpoint.url)
            },
          },
        ]),
  ]
  return <RowsMenu visible onClose={onClose} label={t('v2.tracks.copyLink', 'Copy link')} anchor={anchor} align="start" rows={rows} />
}
