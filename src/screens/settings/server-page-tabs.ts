/** The tabs of a server's page (planning#1129), in order. */
export const SERVER_PAGE_TABS = ['account', 'security', 'notifications', 'network'] as const
export type ServerPageTab = (typeof SERVER_PAGE_TABS)[number]

const LABEL_KEYS: Readonly<Record<ServerPageTab, string>> = {
  account: 'v2.serverPage.tabAccount',
  security: 'v2.serverPage.tabSecurity',
  notifications: 'v2.serverPage.tabNotifications',
  network: 'v2.serverPage.tabNetwork',
}

export function serverPageTabLabelKey(tab: ServerPageTab): string {
  return LABEL_KEYS[tab]
}
