/** A gateway on its page (planning#1422): whether it is reached, what it says of itself, its restart and its own web page. */
import { DEVICE_ROW, GATEWAY_LINK } from './kind-reads.js'
import { AdminLinkSchema, DeviceRowSchema } from './kind-schemas.js'
import { implementsMethod, type StatusAnswer } from './kind-status.js'
import { actionControl, kindRow, same, type KindContext, type KindPart } from './kind-view.js'

/** The names a gateway writes its facts under. */
const FACTS = [
  { key: 'model', from: 'model' },
  { key: 'firmware', from: 'firmware' },
  { key: 'address', from: 'ip' },
] as const

const isWebPage = (url: string): boolean => /^https?:\/\//i.test(url)

export function gatewayView(answer: StatusAnswer, { word, admin, mayCommand }: KindContext): KindPart | undefined {
  const parsed = DeviceRowSchema.safeParse(answer.status[DEVICE_ROW])
  if (!parsed.success) return undefined
  const { online, metadata } = parsed.data
  const say = (key: string): string => word(`v2.devicePage.gateway.${key}`)
  const facts = FACTS.flatMap(({ key, from }) => {
    const value = metadata?.[from]
    return typeof value === 'string' && value !== '' ? [kindRow(key, say(key), value)] : []
  })
  const read = AdminLinkSchema.safeParse(answer.status[GATEWAY_LINK])
  const link = read.success && admin ? read.data.link : null
  // The page is the device's own: it does not open while that is unreachable.
  const opens = link !== null && isWebPage(link.url) && !(link.target === 'device' && online === false)
  // The hub takes a restart from an administrator only.
  const restarts = admin && mayCommand && implementsMethod(answer, 'reboot', 'reboot')
  return {
    headline: say(online === null ? 'unknown' : online ? 'connected' : 'unreachable'),
    look: online === null ? { state: 'unknown', tone: 'muted' } : online ? { state: 'on', tone: 'primary' } : { state: 'alert', tone: 'danger' },
    groups: facts.length === 0 ? [] : [{ key: 'about', title: say('about'), rows: facts }],
    rows: restarts ? [{ id: 'control', icon: 'rotate-ccw', status: null, controls: [actionControl({ id: 'gateway.reboot', label: same(say('restart')), icon: 'rotate-ccw', call: { cap: 'reboot', method: 'reboot', args: {} }, emphasis: 'normal', confirm: null })] }] : [],
    links: opens ? [{ key: 'admin-page', label: link.label, value: null, to: { kind: 'url', url: link.url } }] : [],
  }
}
