/** Which detail a device gets is decided once, from what the hub's model provides. */
import { describe, expect, it } from 'vitest'
import type { HeroModel } from '@dominevo/types'
import { parseHeroModel } from '../../hero/hero-parse.js'
import { detailKind, isNativeKind, nativePageCovers } from '../native-page.js'
import { pageView } from '../page-model.js'
import { cover, heater, modelOf, SAMPLE_MODELS, tx } from '../fixtures/device-models.js'
import { kindSample, statusSamples, type KindSample } from '../fixtures/kind-models.js'

const ask = (part: Partial<Parameters<typeof detailKind>[0]>) => detailKind({ knownType: null, model: undefined, failed: false, reachable: true, ...part })

describe('nativePageCovers', () => {
  it('draws every kind the model describes in full', () => {
    for (const model of Object.values(SAMPLE_MODELS)) expect(nativePageCovers(model), model.type).toBe(true)
    for (const type of ['water-heater', 'cover', 'valve', 'vacuum', 'lawn-mower', 'humidifier', 'heat-pump', 'button', 'script', 'automation', 'image', 'sensor', 'camera']) {
      expect(isNativeKind({ type, role: null }), type).toBe(true)
    }
  })

  it('leaves every other kind, and a kind whose page part an older hub does not send, to the web card', () => {
    for (const type of ['light', 'climate', 'lock', 'media-player', 'fan', 'alarm-panel', 'washer', 'switch']) {
      expect(nativePageCovers(modelOf(1, type, 'x', ['plug', 'primary'], 'on', tx('On'))), type).toBe(false)
    }
  })

  it('leaves a model with a part it cannot draw to the web card, so no control disappears', () => {
    const bar: HeroModel = { ...cover, rows: cover.rows.map((r) => ({ ...r, progress: 0.4 })) }
    expect(nativePageCovers(bar)).toBe(false)
    const newRow: HeroModel = { ...cover, rows: [...cover.rows, { id: 'program', icon: 'play', status: null, controls: [] }] }
    expect(nativePageCovers(newRow)).toBe(false)
    const raw: unknown = { ...cover, rows: [{ ...cover.rows[0], controls: [{ kind: 'dial', id: 'new' }] }] }
    const parsed = parseHeroModel(raw)
    expect(parsed !== null && nativePageCovers(parsed)).toBe(false)
  })
})

describe('a switch the web card draws as a plug', () => {
  const ROLES: readonly KindSample[] = ['role:none', 'role:outlet', 'role:poe-port', 'role:binary-helper', 'role:floodlight', 'role:spotlight', 'role:pir-sensor', 'role:chime', 'role:autotrack', 'role:nightvision', 'role:privacy-mask', 'role:doorbell']

  it.each(ROLES)('%s is drawn here whatever scene the hub gives it', (name) => {
    const model = kindSample(name)
    expect(`role:${model.role ?? 'none'}`).toBe(name)
    expect(nativePageCovers(model)).toBe(true)
    // Not the plug's own scene, which would do for a role this app does not list.
    expect(nativePageCovers({ ...model, scene: { ...model.scene, id: 'fan' } })).toBe(true)
  })
})

describe('a generic device that is a siren', () => {
  const siren = statusSamples().get('genericSiren')
  if (siren === undefined) throw new Error('no sample')
  it('has its siren block from a hub that sends the part, and the web card from one that does not', () => {
    expect(nativePageCovers(siren)).toBe(true)
    expect(pageView(siren, 'en').siren).not.toBeNull()
    expect(nativePageCovers(Object.assign({}, siren, { page: undefined }))).toBe(false)
  })
})

describe('a model of an older hub', () => {
  it('without its later parts is read as not given, never as a link to nothing or a crash', () => {
    const { badges: _b, consumables: _c, consumption: _u, remote: _r, timedRun: _t, powerSupply: _p, ...older } = cover
    const parsed = parseHeroModel(older)
    expect(parsed).toMatchObject({ badges: [], consumables: null, consumption: null, remote: null, timedRun: null, powerSupply: null })
    expect(parsed === null ? null : pageView(parsed, 'en').headline).toBe('Open')
    expect(parseHeroModel({ ...cover, consumables: {} })?.consumables).toBeNull()
  })
})

describe('detailKind', () => {
  it('is pending until the hub has answered, for a kind that may be drawn here', () => {
    expect(ask({})).toBe('pending')
    expect(ask({ knownType: 'cover' })).toBe('pending')
    // Whether the hub sends the page part of these: only the model says.
    for (const type of ['switch', 'light', 'lock', 'control', 'fan', 'siren']) expect(ask({ knownType: type }), type).toBe('pending')
  })

  it('opens the web card at once for a kind never drawn here', () => {
    expect(ask({ knownType: 'a-kind-of-a-newer-hub' })).toBe('web')
  })

  it('follows the model once it is there, even over a failed re-read', () => {
    expect(ask({ model: heater })).toBe('native')
    expect(ask({ model: heater, failed: true })).toBe('native')
    expect(ask({ model: { ...heater, role: null } })).toBe('web')
  })

  it('falls back to the web card, which has its own retry, when no model can come', () => {
    expect(ask({ model: null })).toBe('web')
    expect(ask({ failed: true })).toBe('web')
    expect(ask({ reachable: false })).toBe('web')
  })
})
