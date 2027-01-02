/**
 * What the app hands to the shortcut widget (planning#1824): the apps the shell lists on one server, each with its name,
 * its icon key or the address of its picture, and its tone. Only from a list the HUB answered: the saved copy and a failed
 * read hand over nothing, so the widget keeps what it had and never takes "unknown" for "no apps".
 */
import type { AppShortcutListed } from 'dominevo-push-kit'

import { hubAnswer, type AppCatalog } from '../../apps/app-catalog.js'
import { appIconRequest } from '../../apps/app-icons.js'
import { appShortcutTone } from '../../apps/app-shortcut-tones.js'
import { buildShellApps, type Translate } from '../../apps/shell-model.js'
import type { AppPrefs } from '../../apps/app-prefs.js'

export interface AppShortcutHandOver {
  readonly apps: readonly AppShortcutListed[]
  /** What the request of a picture needs. */
  readonly pictureHeaders: Readonly<Record<string, string>>
}

export interface AppShortcutInput {
  readonly catalog: AppCatalog
  readonly translate: Translate
  readonly prefs: AppPrefs
  readonly platform: string
  readonly serverUrl: string
  readonly token: string | null
}

/** The list to write, in the shell's order (hidden apps included: hiding one from the rail does not withdraw it); `null`: nothing to write. */
export function appShortcutHandOver({ catalog, translate, prefs, platform, serverUrl, token }: AppShortcutInput): AppShortcutHandOver | null {
  const answered = hubAnswer(catalog)
  if (answered.status !== 'answered') return null
  let pictureHeaders: Readonly<Record<string, string>> = {}
  const apps = buildShellApps({ catalog: answered, activeAppId: null, translate, prefs }).allApps.map((app): AppShortcutListed => {
    const tone = appShortcutTone(app.id)
    if (app.icon.kind === 'glyph') return { id: app.id, label: app.label, icon: app.icon.name, tone }
    // The widget has one picture per app: the one for a light surface, which is the one every addon ships.
    const request = appIconRequest(platform, serverUrl, app.addonId, app.icon, false, token)
    if (request.headers !== undefined) pictureHeaders = request.headers
    return { id: app.id, label: app.label, tone, pictureUrl: request.uri }
  })
  return { apps, pictureHeaders }
}
