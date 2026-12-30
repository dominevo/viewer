/**
 * @vitest-environment jsdom
 *
 * Where a ring's pass may be asked: only while the app is connected and signed in (planning#1756).
 */
import { cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RingPassConnection } from '../RingPassConnection.js'
import type { RingPassConnection as Connection } from '../ring-pass.js'

const { app, attached } = vi.hoisted(() => ({
  app: { state: 'connected', token: 'session' as string | null, personEpoch: 3, url: 'https://hub.example' as string | null },
  attached: [] as Connection[],
}))
vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({ state: app.state, controller: { getSystem: () => (app.url === null ? null : { serverUrl: app.url }) } }),
}))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ token: app.token, personEpoch: app.personEpoch }) }))
vi.mock('../ring-pass.js', () => ({
  attachRingPassConnection: (connection: Connection) => {
    attached.push(connection)
    return () => {
      attached.splice(attached.indexOf(connection), 1)
    }
  },
}))

afterEach(() => cleanup())

describe('the connection a ring pass is asked over', () => {
  it('gives the address only while connected and signed in, and says who is', () => {
    const view = render(React.createElement(RingPassConnection))
    const draw = (): void => view.rerender(React.createElement(RingPassConnection))
    const connection = attached[0]
    expect([connection?.address(), connection?.person()]).toEqual(['https://hub.example', 3])
    app.state = 'connecting'
    draw()
    expect(connection?.address()).toBeNull()
    app.state = 'connected'
    app.token = null
    draw()
    expect(connection?.address()).toBeNull()
    app.token = 'session'
    app.personEpoch = 4
    draw()
    expect([connection?.address(), connection?.person()]).toEqual(['https://hub.example', 4])
    view.unmount()
    expect(attached).toEqual([])
  })
})
