import { describe, expect, it } from 'vitest'
import { translateStateWord } from '../state-label.js'
import { keyName, type RemoteLayoutButton } from '../../components/camera/remote/remote-layout.js'

// The shared readers answer in English unless framework-catalogs installed the
// Italian catalogs; each spec imports ONLY the reader's own module, so it fails
// when that module stops importing the catalogs.
const POWER: RemoteLayoutButton = { id: 'k', role: 'power', row: 0, col: 0, rowSpan: 1, colSpan: 1 }

describe('framework catalogs reach the shared readers', () => {
  it('a device state word reads Italian through state-label', () => {
    expect(translateStateWord('open', 'it')).toBe('Aperto')
  })

  it('a remote role name reads Italian through remote-layout', () => {
    expect(keyName(POWER, 'it')).not.toBe(keyName(POWER, 'en'))
  })
})
