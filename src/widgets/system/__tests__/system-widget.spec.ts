/** The system widgets as documents (planning#1667): which slot shows what, who may make it, and what is read back. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { WIDGET_FAMILIES } from '../../designer/create-flow.js'
import { draftFromRaw } from '../../designer/widget-draft.js'
import { widgetDesignsJson } from '../../write-widget-designs.js'
import { systemSampleKeys } from './sample-keys.js'
import {
  SYSTEM_VIEWS,
  needsAdmin,
  planSystemSave,
  systemCopyOf,
  systemDesignOf,
  systemDraftFromRaw,
  systemDraftsOf,
  systemFamiliesOf,
  systemViewsFor,
  type SystemDraft,
} from '../system-widget.js'

const draft: SystemDraft = { id: 'w1', name: 'Batteries', place: 'home', family: 'large', view: 'batteries' }
const SWIFT = readFileSync(join(__dirname, '../../../../modules/push-kit/ios/Core/SystemAnswers.swift'), 'utf8')

describe('what a slot offers', () => {
  it('has the large square on the Home Screen only', () => {
    expect(systemFamiliesOf('home')).toEqual(['small', 'medium', 'large'])
    expect(systemFamiliesOf('lock')).not.toContain('large')
    expect(systemFamiliesOf('watch')).not.toContain('large')
  })

  it('offers everything together only in the large square', () => {
    expect(systemViewsFor('large', true)).toContain('attention')
    for (const family of WIDGET_FAMILIES) expect(systemViewsFor(family, true)).not.toContain('attention')
  })

  it('offers summary, cluster, recordings and space to administrators only', () => {
    for (const family of [...WIDGET_FAMILIES, 'large'] as const) {
      expect(systemViewsFor(family, false).filter((view) => ['summary', 'cluster', 'recordings', 'storage'].includes(view))).toEqual([])
      expect(systemViewsFor(family, false)).toEqual(expect.arrayContaining(['batteries', 'consumables', 'offline']))
    }
    expect(systemViewsFor('small', true)).toEqual(['batteries', 'consumables', 'offline', 'summary', 'cluster', 'recordings'])
    expect(systemViewsFor('accessoryCircular', true)).toContain('storage')
  })
})

describe('the document', () => {
  it('names a view the native reader knows, and asks administrators for the same ones', () => {
    const swiftViews = [...(/enum SystemView[^{]*\{([\s\S]*?)public var needsAdmin/.exec(SWIFT)?.[1] ?? '').matchAll(/^\s+case (.+)$/gm)].flatMap((m) => (m[1] ?? '').split(', '))
    expect([...swiftViews].sort()).toEqual([...SYSTEM_VIEWS].sort())
    const admin = /case ([^:]+): return true/.exec(SWIFT)?.[1]?.split(', ').map((view) => view.slice(1))
    expect(SYSTEM_VIEWS.filter(needsAdmin)).toEqual(admin)
  })

  it('is read back as it was written', () => {
    expect(systemDraftFromRaw(systemDesignOf(draft))).toEqual(draft)
    expect(systemDesignOf(draft)).toMatchObject({ version: 2, families: ['large'], sources: [{ key: 'main', kind: 'system', view: 'batteries' }] })
  })

  it('is refused when its slot cannot show it, or its view is from a newer app', () => {
    const design = systemDesignOf(draft)
    expect(systemDraftFromRaw({ ...design, sources: [{ key: 'main', kind: 'system', view: 'later' }] })).toBeNull()
    expect(systemDraftFromRaw({ ...design, families: ['small'], sources: [{ key: 'main', kind: 'system', view: 'attention' }] })).toBeNull()
    expect(systemDraftFromRaw({ ...design, place: 'watch' })).toBeNull()
    expect(systemDraftFromRaw({ ...design, name: ' ' })).toBeNull()
    expect(systemDraftFromRaw(null)).toBeNull()
  })

  it('is no value design', () => {
    expect(draftFromRaw(systemDesignOf(draft))).toBeNull()
  })
})

describe('saving', () => {
  it('replaces one entry and leaves what this build cannot read', () => {
    const later = { id: 'later', version: 3 }
    const plan = planSystemSave([later, systemDesignOf(draft)], true, { ...draft, name: 'Low' })
    expect(plan).toEqual({ kind: 'ok', list: [later, systemDesignOf({ ...draft, name: 'Low' })] })
  })

  it('waits for the list, and refuses a widget with no name', () => {
    expect(planSystemSave(undefined, false, draft)).toEqual({ kind: 'notReady' })
    expect(planSystemSave([], true, { ...draft, name: '' })).toEqual({ kind: 'invalid' })
  })

  it('names a copy apart from every other widget', () => {
    expect(systemCopyOf(draft, 'w2', ['Batteries', 'Batteries 2'])).toEqual({ ...draft, id: 'w2', name: 'Batteries 3' })
  })
})

describe('the hand-off to native', () => {
  it('adds the system widgets after the designs, and leaves the designs as they are without any', () => {
    expect(JSON.parse(widgetDesignsJson([], [systemDesignOf(draft), { id: 'x' }]))).toEqual({ designs: [systemDesignOf(draft)] })
    expect(JSON.parse(widgetDesignsJson([], []))).toEqual({ designs: [] })
    expect(systemDraftsOf('no list')).toEqual([])
  })
})

describe('the words of the preview', () => {
  it.each(['en', 'it'] as const)('are all there in %s', (language) => {
    const words: unknown = JSON.parse(readFileSync(join(__dirname, `../../../../locales/${language}.json`), 'utf8'))
    const at = (key: string): unknown => key.split('.').reduce<unknown>((node, part) => (typeof node === 'object' && node !== null ? Object.entries(node).find(([name]) => name === part)?.[1] : undefined), words)
    const keys = systemSampleKeys()
    expect(keys.length).toBeGreaterThan(20)
    expect(keys.filter((key) => typeof at(key) !== 'string')).toEqual([])
  })
})
