/**
 * `/account` — kept so a deep link or a bookmark to the old Account screen still lands somewhere (planning#1118).
 *
 * The account is a group of the active server's page in Settings now (`settings/ServerPage.tsx`: password, passkeys,
 * two-step verification, sessions, linked accounts, tokens, this device's certificate), so this route redirects to
 * that page. The sections themselves live on in this folder and are drawn there.
 */
import React from 'react'
import { Redirect } from 'expo-router'

import { useServer } from '../../app/ServerProvider.js'
import { ACCOUNT_PATH } from '../../apps/shell-model.js'
import { pageHref, SETTINGS_PATH } from '../settings/settings-pages.js'

/** The Account route; `/settings/sign-in` redirects to it, and it redirects to the active server's page. */
export { ACCOUNT_PATH }

export function AccountScreen(): React.JSX.Element {
  const { server } = useServer()
  return <Redirect href={server === null ? SETTINGS_PATH : pageHref({ kind: 'server', serverId: server.id })} />
}
