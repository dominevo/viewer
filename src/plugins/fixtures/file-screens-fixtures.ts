// i18n-ok-file: made-up files for the screenshots of the kit's file parts (planning#1577)
import type { ActionSheetAction } from '../../components/ui/ActionSheet.js'

const DAY_LOG = [
  'INFO  scheduler: job "backup" started',
  'INFO  backup: 1284 files to check',
  'WARN  backup: /srv/photos/tmp is not readable, skipped',
  'INFO  http: GET /status 200 4ms',
  'INFO  http: GET /status 200 3ms',
  'ERROR mail: smtp.example.com did not answer (timeout 5s)',
  'INFO  mail: next try in 60s',
  'INFO  backup: 412 of 1284 files checked',
  'INFO  backup: 1284 of 1284 files checked',
  'INFO  scheduler: job "backup" finished in 60s',
] as const

const two = (n: number): string => String(n).padStart(2, '0')

/** `count` lines of a made-up log, one every seven seconds. */
export function fixtureLog(count: number, from = 0): string {
  return Array.from({ length: count }, (_, i) => {
    const at = (from + i) * 7
    return `${two(Math.floor(at / 3600) % 24)}:${two(Math.floor(at / 60) % 60)}:${two(at % 60)} ${DAY_LOG[(from + i) % DAY_LOG.length]}\n`
  }).join('')
}

export const FIXTURE_CONFIG = `# backup settings
server:
  address: 0.0.0.0
  port: 8080

backup:
  source: /srv/photos
  target: /srv/backup
  every: 24h
  keep: 7
`

export const FIXTURE_PAGE = `<!doctype html>
<html>
  <head>
    <title>Status</title>
    <script src="app.js"></script>
  </head>
  <body onload="start()">
    <h1>Status</h1>
  </body>
</html>
`

const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 4 3"><rect width="4" height="3" fill="lightblue"/><rect y="1.4" width="4" height="1.6" fill="steelblue"/><path d="M0 2Q2 1.8 4 2.1V3H0Z" fill="wheat"/><circle cx="3" cy=".6" r=".25" fill="lemonchiffon"/></svg>`

export const FIXTURE_PICTURE_URL = `data:image/svg+xml,${encodeURIComponent(PICTURE)}`

const noop = (): void => undefined

export const FIXTURE_FILE_ACTIONS: readonly ActionSheetAction[] = [
  { id: 'open', label: 'Open', description: 'See it here, without downloading it', onPress: noop },
  { id: 'share', label: 'Share', description: 'Send it to a person or to another app', onPress: noop },
  { id: 'edit', label: 'Edit', description: 'Change the text and save it on the machine', onPress: noop },
  { id: 'info', label: 'Information', description: 'Size, date and permissions', onPress: noop },
  { id: 'download', label: 'Download', description: 'Save a copy on this device', onPress: noop },
  { id: 'copy', label: 'Copy', description: 'Then open the destination and paste', onPress: noop },
  { id: 'move', label: 'Move', description: 'Then open the destination and paste', onPress: noop },
  { id: 'copy-to', label: 'Copy to the garage server', description: 'Into the folder shown in the other pane', onPress: noop },
  { id: 'move-to', label: 'Move to the garage server', description: 'Into the folder shown in the other pane', onPress: noop },
  { id: 'rename', label: 'Rename or move', description: 'Change the name, or move it in this share', onPress: noop },
  { id: 'delete', label: 'Delete', description: 'Deleted from the machine. You are asked first', tone: 'danger', onPress: noop },
]
