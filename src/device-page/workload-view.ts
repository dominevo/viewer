/**
 * A virtual machine, a container, an app or a host on its page (planning#1422): what it is doing and since when, what it
 * uses, where it answers, and the commands its provider declares.
 *
 * The state words and the commands are the capability's own; a machine is powered on, shut down and rebooted instead, in the
 * words of its web card.
 */
import type { HeroRow } from '@dominevo/types'

import { formatBytes } from '../data/export-format.js'
import { commandName, fieldName, valueName } from './history/cap-words.js'
import { implementsMethod, type StatusAnswer } from './kind-status.js'
import { WORKLOAD_HOST, WORKLOAD_OPTIONS } from './kind-reads.js'
import { HostRowSchema, WorkloadOptionsSchema, WorkloadSchema, type WorkloadCan, type WorkloadReading } from './kind-schemas.js'
import { actionControl, DASH, kindRow, percent, same, type KindContext, type KindGroup, type KindLink, type KindPart, type KindRow } from './kind-view.js'
import { stationValue } from './station-view.js'

export const WORKLOAD_CAP = 'workload'
export type WorkloadCommand = 'start' | 'stop' | 'restart' | 'pause' | 'resume' | 'forceStop'

interface CommandRule {
  readonly by: keyof WorkloadCan
  /** The states it is taken in. */
  readonly from: readonly string[]
  readonly icon: HeroRow['icon']
}
/** The capability's own rule (`deriveWorkloadControls`), which the types this app may import do not carry. */
const COMMANDS: Readonly<Record<WorkloadCommand, CommandRule>> = {
  start: { by: 'supportsStart', from: ['stopped', 'crashed'], icon: 'play' },
  stop: { by: 'supportsStop', from: ['running', 'paused', 'starting'], icon: 'square' },
  restart: { by: 'supportsRestart', from: ['running', 'paused'], icon: 'rotate-ccw' },
  pause: { by: 'supportsPause', from: ['running'], icon: 'pause' },
  resume: { by: 'supportsPause', from: ['paused'], icon: 'circle-play' },
  forceStop: { by: 'supportsForceStop', from: ['running', 'paused', 'starting', 'stopping'], icon: 'octagon-x' },
}

/** A state that is not known takes everything but a pause. */
export const takes = (command: WorkloadCommand, state: string | null): boolean => (state === null ? command !== 'pause' && command !== 'resume' : COMMANDS[command].from.includes(state))
export const declares = (command: WorkloadCommand, can: WorkloadCan): boolean => can[COMMANDS[command].by]

const HOST_ROLE = 'host'
const HOST_STATES: Readonly<Record<string, string>> = { running: 'online', stopped: 'shutDown', crashed: 'down' }
const HOST_COMMANDS: Readonly<Partial<Record<WorkloadCommand, string>>> = { start: 'powerOn', stop: 'powerOff', restart: 'reboot' }

/** The one that the state calls for of start and stop, of pause and resume; both ends while the state is not known. */
function offered(state: string | null): readonly WorkloadCommand[] {
  const down = state === 'stopped' || state === 'crashed'
  return [...(state === null || down ? (['start'] as const) : []), ...(down ? [] : (['stop'] as const)), 'restart', state === 'paused' ? 'resume' : 'pause', 'forceStop']
}

const commandId = (command: WorkloadCommand): string => `workload.${command}`
const EPOCH_2000 = 946_684_800_000
const KILO = 1000

export function workloadView(raw: unknown, answer: StatusAnswer, role: string | null, context: KindContext): KindPart | undefined {
  const parsed = WorkloadSchema.safeParse(raw)
  if (!parsed.success) return undefined
  const { word, language, now, mayCommand, admin } = context
  const { state, since, hostDeviceId } = parsed.data
  const options = WorkloadOptionsSchema.safeParse(answer.status[WORKLOAD_OPTIONS])
  const can = options.success ? options.data : null
  const say = (key: string): string => word(`v2.devicePage.workload.${key}`)
  const hostState = role === HOST_ROLE && state !== null ? HOST_STATES[state] : undefined
  // The hub takes a forced stop from an administrator only.
  const commands = can === null || !mayCommand ? [] : offered(state).filter((c) => declares(c, can) && implementsMethod(answer, WORKLOAD_CAP, c) && (c !== 'forceStop' || admin))
  const nameOf = (command: WorkloadCommand): string => {
    const own = role === HOST_ROLE ? HOST_COMMANDS[command] : undefined
    return own === undefined ? (commandName(WORKLOAD_CAP, command, {}, language) ?? command) : say(own)
  }
  // The filled button takes the tone of the state; over a crash that is the colour of danger, which a start is not.
  const filled = (command: WorkloadCommand): boolean => command === 'start' && state !== 'crashed'
  const row: HeroRow = {
    id: 'control',
    icon: 'box',
    status: null,
    controls: commands.map((command) => actionControl({ id: commandId(command), label: same(nameOf(command)), icon: COMMANDS[command].icon, call: { cap: WORKLOAD_CAP, method: command, args: {} }, emphasis: filled(command) ? 'primary' : 'normal', confirm: null })),
  }
  return {
    headline: state === null ? say('unknown') : hostState === undefined ? valueName(WORKLOAD_CAP, 'state', state, language, { on: '', off: '' }) : say(hostState),
    since: since !== null && since >= EPOCH_2000 && since <= now ? { at: since, kind: 'changed' } : null,
    // Without them it is not known what it can do: the missing buttons are said.
    note: can === null ? word('v2.devicePage.status.unread') : null,
    groups: groupsOf(parsed.data, can, say, context).filter((group) => group.rows.length > 0),
    rows: commands.length === 0 ? [] : [row],
    held: commands.filter((command) => !takes(command, state)).map(commandId),
    links: hostLink(hostDeviceId, answer.status[WORKLOAD_HOST], say),
  }
}

function hostLink(deviceId: number | null, raw: unknown, say: (key: string) => string): readonly KindLink[] {
  if (deviceId === null) return []
  // The machine that was read last may be the one before.
  const host = HostRowSchema.safeParse(raw)
  const name = host.success && host.data.id === deviceId ? host.data.name : ''
  return [{ key: 'host', label: say('host'), value: name === '' ? null : name, to: { kind: 'device', deviceId, name } }]
}

/** "75% · 6.0 GB / 8.0 GB": the share, and what it is a share of. */
function usage(used: number | null, total: number | null, share: number | null, language: string): string | null {
  const part = share ?? (used !== null && total !== null && total > 0 ? (used / total) * 100 : null)
  const bytes = (value: number): string => (value === 0 ? '0 B' : formatBytes(value, language))
  const amount = used === null && total === null ? null : [used === null ? DASH : bytes(used), ...(total === null ? [] : [bytes(total)])].join(' / ')
  const said = [percent(part), amount].filter((text) => text !== null)
  return said.length === 0 ? null : said.join(' · ')
}

function groupsOf(own: WorkloadReading, can: WorkloadCan | null, say: (key: string) => string, { language, units }: KindContext): readonly KindGroup[] {
  const { resources: r } = own
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
  const speed = (kbps: number | null): string | null => (kbps === null ? null : kbps >= KILO ? `${number.format(kbps / KILO)} Mbit/s` : `${Math.round(kbps)} kbit/s`)
  const named = (field: string): string => fieldName(WORKLOAD_CAP, `resources.${field}`, language)
  /** Only what it reports; the share of the processor and of the memory are always there, as on the web card. */
  const more: readonly KindRow[] = [
    kindRow('disk', say('disk'), usage(r.diskUsedBytes, r.diskTotalBytes, null, language)),
    kindRow('temperature', named('temperature'), stationValue({ temperature: r.temperature }, 'temperature', units, language)),
    kindRow('load', say('load'), r.load1 === null ? null : number.format(r.load1)),
    kindRow('vcpus', say('vcpus'), r.vcpus === null ? null : number.format(r.vcpus)),
    kindRow('received', say('received'), speed(r.netRxKbps)),
    kindRow('sent', say('sent'), speed(r.netTxKbps)),
  ].filter(({ value }) => value !== null)
  const cpu = kindRow('cpu', named('cpuPercent'), percent(r.cpuPercent))
  const memory = kindRow('memory', named('memoryPercent'), usage(r.memoryUsedBytes, r.memoryLimitBytes, r.memoryPercent, language))
  // What the provider declares is not known: what it reports is still shown.
  const has = (section: keyof WorkloadCan): boolean => can === null || can[section]
  const about: readonly (KindRow | null)[] = [
    own.updateAvailable === true && has('hasUpdateCheck') ? kindRow('update', say('update'), '') : null,
    own.os === null ? null : kindRow('os', say('os'), own.os),
    own.version === null ? null : kindRow('version', say('version'), own.version),
    own.image === null ? null : kindRow('image', say('image'), own.image),
    own.autostart === null || !has('hasAutostart') ? null : kindRow('autostart', say(own.autostart ? 'autostartOn' : 'autostartOff'), ''),
  ]
  return [
    { key: 'resources', title: say('resources'), rows: has('hasResources') ? [cpu, memory, ...more] : [] },
    { key: 'about', title: say('about'), rows: about.filter((line) => line !== null) },
    { key: 'ports', title: say('ports'), rows: has('hasPorts') ? own.ports.map(({ port, protocol, hostIp, hostPort }, i) => kindRow(`port-${i}`, `${port}/${protocol}`, hostPort === null ? '' : [hostIp, String(hostPort)].filter((part) => part !== null).join(':'))) : [] },
    { key: 'addresses', title: say('addresses'), rows: has('hasAddresses') ? own.addresses.map((address, i) => kindRow(`address-${i}`, address, '')) : [] },
  ]
}
