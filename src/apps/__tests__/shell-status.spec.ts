import { describe, expect, it } from 'vitest'

import { shellStatus, type ShellStatusInput } from '../shell-status.js'

const base: ShellStatusInput = { connection: 'connected', channel: 'lan', notifications: null }

describe('shellStatus (planning#1223)', () => {
  it('a LAN route over a live link is success, named in the line', () => {
    expect(shellStatus(base)).toEqual({ tone: 'success', notificationsOn: false, statusLine: ['v2.apps.statusConnected', 'v2.apps.routeLocal'] })
  })

  it('loopback (the hub-served web app) is local too', () => {
    expect(shellStatus({ ...base, channel: 'loopback' }).tone).toBe('success')
  })

  it('a public route is warning', () => {
    expect(shellStatus({ ...base, channel: 'public' })).toMatchObject({ tone: 'warning', statusLine: ['v2.apps.statusConnected', 'v2.apps.routeRemote'] })
  })

  it('an unnamed route, or none known yet, is hollow and claims no route', () => {
    for (const channel of ['unknown', null] as const) {
      expect(shellStatus({ ...base, channel })).toMatchObject({ tone: 'hollow', statusLine: ['v2.apps.statusConnected'] })
    }
  })

  it('a link that is not up outranks the route: the channel keeps its last value while disconnected', () => {
    expect(shellStatus({ ...base, connection: 'disconnected', channel: 'lan' })).toMatchObject({ tone: 'neutral', statusLine: ['v2.apps.statusOffline'] })
    expect(shellStatus({ ...base, connection: 'connecting', channel: 'public' })).toMatchObject({ tone: 'pulsing', statusLine: ['v2.apps.statusConnecting'] })
  })

  it('notifications are on only for a registered phone, and tail the line', () => {
    expect(shellStatus({ ...base, notifications: 'on' })).toMatchObject({ notificationsOn: true, statusLine: ['v2.apps.statusConnected', 'v2.apps.routeLocal', 'v2.apps.statusNotificationsOn'] })
    for (const notifications of ['off', 'denied', 'unregistered', null] as const) {
      expect(shellStatus({ ...base, notifications }).notificationsOn).toBe(false)
    }
  })
})
