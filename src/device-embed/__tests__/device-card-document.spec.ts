import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TILE_CONFIRMS } from '@dominevo/types/client'
import { afterEach, describe, expect, it } from 'vitest'
import {
  deviceCardCommandScript,
  deviceCardWebViewKey,
} from '../use-device-card-document.js'
import { hiddenDocumentDecision, DEVICE_CARD_DOCUMENT_TTL_MS } from '../use-hidden-device-document.js'
import {
  armDeviceCardConfirm,
  deviceCardSession,
  dropDeviceCard,
  dropParkedDeviceCard,
  parkDeviceCard,
  peekDeviceCardConfirm,
  presentDeviceCard,
  takeDeviceCardConfirm,
} from '../device-card-session.js'
import { parseDeviceConfirm } from '../device-confirm.js'

describe('device card document', () => {
  it('keys the document on the reload nonce alone', () => {
    expect(deviceCardWebViewKey(0)).toBe('device-card:0')
    expect(deviceCardWebViewKey(2)).not.toMatch(/token|embed\/device/)
  })

  it('tells the page to show a device or take a token, as a message event', () => {
    const show = deviceCardCommandScript({ type: 'show-device', deviceId: 23, theme: 'dark', lang: 'en' })
    expect(show).toContain('show-device')
    expect(show).toContain('23')
    expect(show).toContain("new MessageEvent('message'")
    expect(show.endsWith('true;')).toBe(true)
    const token = deviceCardCommandScript({ type: 'set-token', token: 'next' })
    expect(token).toContain('set-token')
    expect(token).toContain('next')
  })

  it('drops a hidden document after the bound or on a memory warning, and keeps a visible one', () => {
    expect(hiddenDocumentDecision(true, DEVICE_CARD_DOCUMENT_TTL_MS, false, DEVICE_CARD_DOCUMENT_TTL_MS)).toBe('drop')
    expect(hiddenDocumentDecision(true, DEVICE_CARD_DOCUMENT_TTL_MS - 1, false, DEVICE_CARD_DOCUMENT_TTL_MS)).toBe(
      'keep',
    )
    expect(hiddenDocumentDecision(true, 0, true, DEVICE_CARD_DOCUMENT_TTL_MS)).toBe('drop')
    expect(hiddenDocumentDecision(false, DEVICE_CARD_DOCUMENT_TTL_MS, true, DEVICE_CARD_DOCUMENT_TTL_MS)).toBe('keep')
  })
})

describe('device card session', () => {
  afterEach(() => {
    dropDeviceCard()
  })

  it('parks a presented card and only drops it once it is parked', () => {
    presentDeviceCard({ deviceId: 7, deviceName: 'Plug', deviceType: 'switch' })
    expect(deviceCardSession()?.phase).toBe('open')
    dropParkedDeviceCard()
    expect(deviceCardSession()?.phase).toBe('open')
    parkDeviceCard()
    expect(deviceCardSession()?.phase).toBe('parked')
    dropParkedDeviceCard()
    expect(deviceCardSession()).toBeNull()
    presentDeviceCard({ deviceId: 8, deviceName: 'Lamp', deviceType: 'light' })
    dropDeviceCard()
    expect(deviceCardSession()).toBeNull()
  })
})

describe('a device link that arms a confirmation', () => {
  afterEach(() => {
    dropDeviceCard()
  })

  it('knows the hub words and no other', () => {
    for (const word of TILE_CONFIRMS) expect(parseDeviceConfirm(word)).toBe(word)
    for (const raw of ['self-destruct', '', undefined, 'UNLOCK', 'unlock ']) expect(parseDeviceConfirm(raw)).toBeNull()
  })

  it('hands the armed prompt out once, to its own device only', () => {
    presentDeviceCard({ deviceId: 103, deviceName: 'Garage', deviceType: 'cover' })
    armDeviceCardConfirm(103, 'garage-close')
    expect(takeDeviceCardConfirm(104)).toBeNull()
    expect(takeDeviceCardConfirm(103)).toBe('garage-close')
    expect(takeDeviceCardConfirm(103)).toBeNull()
  })

  it('arms nothing for a plain or unknown link, or for a card that is not the held one', () => {
    presentDeviceCard({ deviceId: 103, deviceName: 'Garage', deviceType: 'cover' })
    expect(peekDeviceCardConfirm(103)).toBeNull()
    armDeviceCardConfirm(104, 'unlock')
    expect(peekDeviceCardConfirm(104)).toBeNull()
    expect(takeDeviceCardConfirm(103)).toBeNull()
  })

  it('arms a second link to the card that is already mounted, once each', () => {
    presentDeviceCard({ deviceId: 103, deviceName: 'Garage', deviceType: 'cover' })
    armDeviceCardConfirm(103, 'unlock')
    expect(takeDeviceCardConfirm(103)).toBe('unlock')
    armDeviceCardConfirm(103, 'siren')
    expect(takeDeviceCardConfirm(103)).toBe('siren')
    expect(takeDeviceCardConfirm(103)).toBeNull()
  })

  it('drops an untaken prompt on park and on any present, so a later plain open never shows it', () => {
    presentDeviceCard({ deviceId: 103, deviceName: 'Garage', deviceType: 'cover' })
    armDeviceCardConfirm(103, 'unlock')
    parkDeviceCard()
    expect(peekDeviceCardConfirm(103)).toBeNull()
    presentDeviceCard({ deviceId: 103, deviceName: 'Garage', deviceType: 'cover' })
    expect(takeDeviceCardConfirm(103)).toBeNull()
    armDeviceCardConfirm(103, 'unlock')
    presentDeviceCard({ deviceId: 103, deviceName: 'Garage door', deviceType: 'cover' })
    expect(peekDeviceCardConfirm(103)).toBeNull()
    presentDeviceCard({ deviceId: 104, deviceName: 'Hall', deviceType: 'switch' })
    expect(peekDeviceCardConfirm(104)).toBeNull()
  })

  it('tells the page to open its prompt with exactly this message, which carries no command', () => {
    const script = deviceCardCommandScript({ type: 'open-confirm', deviceId: 103, word: 'unlock' })
    const payload = /var d=("(?:[^"\\]|\\.)*");/.exec(script)?.[1] ?? ''
    expect(JSON.parse(JSON.parse(payload))).toEqual({ type: 'open-confirm', deviceId: 103, word: 'unlock' })
  })

  it('lists the confirmation words of the hub in every native copy', () => {
    const root = join(__dirname, '../../../modules/push-kit/ios')
    const words = (file: string, pattern: RegExp): string[] => {
      const text = readFileSync(join(root, file), 'utf8')
      const found = pattern.exec(text)
      return [...(found?.[1] ?? found?.[0] ?? '').matchAll(/"([a-z-]+)"/g)].map((m) => m[1] ?? '')
    }
    const expected = [...TILE_CONFIRMS].sort()
    expect(words('Core/WidgetDeepLink.swift', /confirmWords: Set<String> = \[([^\]]*)\]/).sort()).toEqual(expected)
    expect(words('WatchCore/WatchTiles.swift', /enum WatchTileConfirm[\s\S]*?default: return \.other/).sort()).toEqual(expected)
    expect(words('WatchCore/LevelData.swift', /static func confirmWord[\s\S]*?case \.other: return nil/).sort()).toEqual(expected)
  })
})
