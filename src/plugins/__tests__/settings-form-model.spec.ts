import { describe, expect, it } from 'vitest'

import {
  addRow,
  buildPatch,
  conditionHolds,
  fieldVisible,
  initialValues,
  moveRow,
  originalRowFor,
  rowsOf,
  parseSettingsSchema,
  pathNodeId,
  parseNumberInput,
  removeRow,
  rowTitle,
  secretState,
  SECRET_CLEAR,
  stripHtml,
  type SettingsField,
} from '../settings-form-model.js'

const VIEW = { $secret: 'secret://media-library/cluster/plexToken', v: 1, set: true }

const WIRE = {
  sections: [
    {
      id: 'series',
      title: 'Series source',
      fields: [
        { type: 'text', key: 'seriesArrUrl', label: 'Sonarr URL', description: 'Address', value: 'http://a:8989' },
        { type: 'password', key: 'seriesArrKey', label: 'Sonarr API key', value: VIEW },
        { type: 'number', key: 'rescanMinutes', label: 'Rescan', value: null, default: 60, min: 0 },
        { type: 'boolean', key: 'trickplay', label: 'Thumbs', value: true },
        { type: 'textarea', key: 'folderRoots', label: 'Folders', value: '/a\n/b' },
        { type: 'select', key: 'mode', label: 'Mode', value: 'b', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
        {
          type: 'multiselect', key: 'services', label: 'Services', value: ['8'], creatable: true,
          options: [{ value: '8', label: 'Netflix' }],
        },
        { type: 'info', key: 'guide', label: 'Guide', content: '<p>Get a <a href="x">key</a>.</p>', format: 'html' },
        { type: 'addon-action-button', key: '__run', label: 'Run' },
        { type: 'color', key: 'tint', label: 'Tint', value: 'red' },
        {
          type: 'editable-array', key: 'providers', label: 'Providers', reorderable: true, fixedRows: true, itemIdKey: 'id',
          rowTitleTemplate: '{name}',
          value: [{ id: 'tmdb', name: 'TMDB', enabled: true, apiKey: VIEW }, { id: 'local', name: 'Local', enabled: true, apiKey: null }],
          itemFields: [
            { type: 'text', key: 'id', label: 'Provider', showWhen: { field: 'id', equals: '' } },
            { type: 'boolean', key: 'enabled', label: 'Use' },
            { type: 'password', key: 'apiKey', label: 'Key', showWhen: { field: 'id', in: ['tmdb'] } },
          ],
        },
      ],
    },
  ],
}

function field(key: string): SettingsField {
  const schema = parseSettingsSchema(WIRE)
  const found = schema?.sections.flatMap((s) => s.fields).find((f) => f.key === key)
  if (found === undefined) throw new Error(`no field ${key}`)
  return found
}

describe('parseSettingsSchema: field-type mapping', () => {
  it('maps every type the media-library schema uses and never throws on the rest', () => {
    const kinds = Object.fromEntries(
      (parseSettingsSchema(WIRE)?.sections[0]?.fields ?? []).map((f) => [f.key, f.kind]),
    )
    expect(kinds).toEqual({
      seriesArrUrl: 'text',
      seriesArrKey: 'secret',
      rescanMinutes: 'number',
      trickplay: 'boolean',
      folderRoots: 'textarea',
      mode: 'select',
      services: 'multiselect',
      guide: 'info',
      __run: 'unsupported',
      tint: 'unsupported',
      providers: 'array',
    })
  })

  it('keeps section titles and the field label, description and options', () => {
    const schema = parseSettingsSchema(WIRE)
    expect(schema?.sections[0]).toMatchObject({ id: 'series', title: 'Series source' })
    expect(field('seriesArrUrl')).toMatchObject({ label: 'Sonarr URL', description: 'Address' })
    expect(field('services')).toMatchObject({ creatable: true, options: [{ value: '8', label: 'Netflix' }] })
  })

  it('answers null for a payload that is not a settings schema', () => {
    expect(parseSettingsSchema(null)).toBeNull()
    expect(parseSettingsSchema({})).toBeNull()
    expect(parseSettingsSchema({ sections: 'x' })).toBeNull()
  })

  it('drops a field without a key or type instead of crashing', () => {
    const schema = parseSettingsSchema({ sections: [{ id: 's', title: 'S', fields: [{ type: 'text' }, 7, { key: 'k', label: 'K' }, { type: 'text', key: 'ok', label: 'Ok' }] }] })
    expect(schema?.sections[0]?.fields.map((f) => f.key)).toEqual(['ok'])
  })

  it('an unknown type is read-only: it carries its label and the type name', () => {
    expect(field('tint')).toMatchObject({ kind: 'unsupported', label: 'Tint', type: 'color' })
  })
})

describe('initialValues', () => {
  it('uses the stored value, the default when none, and the secret view as is', () => {
    const values = initialValues(parseSettingsSchema(WIRE)!)
    expect(values['seriesArrUrl']).toBe('http://a:8989')
    expect(values['rescanMinutes']).toBe(60)
    expect(values['seriesArrKey']).toEqual(VIEW)
    expect(values['trickplay']).toBe(true)
    expect(values['services']).toEqual(['8'])
  })

  it('a secret with nothing stored reads null, never an empty string', () => {
    const schema = parseSettingsSchema({ sections: [{ id: 's', title: 'S', fields: [{ type: 'password', key: 'p', label: 'P', value: null }] }] })!
    expect(initialValues(schema)['p']).toBeNull()
  })
})

describe('a secret never carries a value', () => {
  it('a plaintext string in a secret field is read as "set" and is not kept', () => {
    const schema = parseSettingsSchema({ sections: [{ id: 's', title: 'S', fields: [{ type: 'password', key: 'p', label: 'P', value: 'hunter2' }] }] })!
    const initial = initialValues(schema)
    expect(JSON.stringify(initial)).not.toContain('hunter2')
    expect(secretState(initial['p'], initial['p'])).toBe('set')
  })
})

describe('conditions', () => {
  const values = { mode: 'x', list: ['a', 'b'], on: true }
  it('equals, notEquals, in, notIn, includes, notIncludes', () => {
    expect(conditionHolds({ field: 'mode', equals: 'x' }, values)).toBe(true)
    expect(conditionHolds({ field: 'mode', equals: 'y' }, values)).toBe(false)
    expect(conditionHolds({ field: 'mode', notEquals: 'y' }, values)).toBe(true)
    expect(conditionHolds({ field: 'mode', in: ['x', 'z'] }, values)).toBe(true)
    expect(conditionHolds({ field: 'mode', notIn: ['x'] }, values)).toBe(false)
    expect(conditionHolds({ field: 'list', includes: 'a' }, values)).toBe(true)
    expect(conditionHolds({ field: 'list', notIncludes: 'a' }, values)).toBe(false)
    expect(conditionHolds({ field: 'on', equals: true }, values)).toBe(true)
  })

  it('a field with no condition is visible; one whose condition fails is not', () => {
    expect(fieldVisible(field('seriesArrUrl'), {})).toBe(true)
    const gated = { ...field('seriesArrUrl'), showWhen: { field: 'mode', equals: 'a' } }
    expect(fieldVisible(gated, { mode: 'b' })).toBe(false)
  })
})

describe('buildPatch', () => {
  const schema = parseSettingsSchema(WIRE)!
  const initial = initialValues(schema)

  it('an untouched form sends nothing', () => {
    expect(buildPatch(schema, initial, initial)).toEqual({})
  })

  it('sends only the keys whose draft differs', () => {
    const draft = { ...initial, seriesArrUrl: 'http://b:8989', trickplay: false }
    expect(buildPatch(schema, initial, draft)).toEqual({ seriesArrUrl: 'http://b:8989', trickplay: false })
  })

  it('a typed secret is sent as the plain string; the stored view is never sent back as a value', () => {
    expect(buildPatch(schema, initial, { ...initial, seriesArrKey: 'abc' })).toEqual({ seriesArrKey: 'abc' })
  })

  it('clearing a secret sends the clear instruction', () => {
    expect(buildPatch(schema, initial, { ...initial, seriesArrKey: SECRET_CLEAR })).toEqual({ seriesArrKey: { $secretClear: true } })
  })

  it('an emptied secret box is KEEP: it sends nothing', () => {
    expect(buildPatch(schema, initial, { ...initial, seriesArrKey: '' })).toEqual({})
  })

  it('an edited row sends the whole array with the secret cell of the other row untouched', () => {
    const rows = initial['providers'] as Record<string, unknown>[]
    const edited = [{ ...rows[0], apiKey: 'tmdb-token' }, rows[1]]
    expect(buildPatch(schema, initial, { ...initial, providers: edited })).toEqual({ providers: edited })
  })

  it('an unsupported field is never written', () => {
    expect(buildPatch(schema, initial, { ...initial, tint: 'blue', __run: 1 })).toEqual({})
  })
})

describe('secretState: write-only', () => {
  it('reads set, not set, will change and will clear without ever returning a value', () => {
    expect(secretState(VIEW, VIEW)).toBe('set')
    expect(secretState(null, null)).toBe('not-set')
    expect(secretState(VIEW, 'new')).toBe('will-change')
    expect(secretState(null, 'new')).toBe('will-change')
    expect(secretState(VIEW, SECRET_CLEAR)).toBe('will-clear')
    expect(secretState(VIEW, '')).toBe('set')
  })
})

describe('numbers', () => {
  it('parses a typed number and refuses text, empties and out-of-range', () => {
    expect(parseNumberInput('15', { min: 0 })).toEqual({ ok: true, value: 15 })
    expect(parseNumberInput('abc', {})).toEqual({ ok: false })
    expect(parseNumberInput('', { required: true })).toEqual({ ok: false })
    expect(parseNumberInput('', {})).toEqual({ ok: true, value: null })
    expect(parseNumberInput('7', { min: 1, step: 2 })).toEqual({ ok: true, value: 7 })
    expect(parseNumberInput('8', { min: 1, step: 2 })).toEqual({ ok: false })
    expect(parseNumberInput('0.3', { step: 0.1 })).toEqual({ ok: true, value: 0.3 })
    expect(parseNumberInput('-1', { min: 0 })).toEqual({ ok: false })
    expect(parseNumberInput('9', { max: 5 })).toEqual({ ok: false })
  })
})

describe('array rows', () => {
  const rows = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }]
  it('moves a row up and down, and refuses past the ends', () => {
    expect(moveRow(rows, 1, -1).map((r) => r['id'])).toEqual(['b', 'a', 'c'])
    expect(moveRow(rows, 1, 1).map((r) => r['id'])).toEqual(['a', 'c', 'b'])
    expect(moveRow(rows, 0, -1)).toEqual(rows)
    expect(moveRow(rows, 2, 1)).toEqual(rows)
  })
  it('does not mutate its input', () => {
    const copy = JSON.parse(JSON.stringify(rows))
    moveRow(rows, 1, -1)
    removeRow(rows, 0, 0)
    expect(rows).toEqual(copy)
  })
  it('add honours maxRows and starts from defaultItem; remove honours minRows', () => {
    expect(addRow(rows, { defaultItem: { id: 'n' }, maxRows: 4 })).toHaveLength(4)
    expect(addRow(rows, { maxRows: 3 })).toHaveLength(3)
    expect(removeRow(rows, 0, 1)).toHaveLength(2)
    expect(removeRow(rows, 0, 3)).toHaveLength(3)
  })
  it('titles a row from the template, an em dash for a missing key, Row N without one', () => {
    const labels = { row: (n: number) => `Riga ${n}`, missing: '?' }
    expect(rowTitle(rows[0]!, 0, '{name}', labels)).toBe('A')
    expect(rowTitle({ name: '' }, 0, '{host}:{name}', labels)).toBe('?:?')
    expect(rowTitle({}, 1, undefined, labels)).toBe('Riga 2')
  })
})

describe('row lookup', () => {
  const originals = [{ id: 'a', k: 1 }, { id: 'b', k: 2 }]
  it('finds the served row by id after a reorder, else by position, else empty', () => {
    expect(originalRowFor(originals, { id: 'b' }, 0, 'id')).toEqual({ id: 'b', k: 2 })
    expect(originalRowFor(originals, { id: '' }, 1, 'id')).toEqual({ id: 'b', k: 2 })
    expect(originalRowFor(originals, { id: 'z' }, 5, 'id')).toEqual({})
  })
  it('rowsOf keeps records only', () => {
    expect(rowsOf([{ a: 1 }, 3, null, [1]])).toEqual([{ a: 1 }])
    expect(rowsOf(undefined)).toEqual([])
  })
})

describe('stripHtml', () => {
  it('reads an info field as plain text', () => {
    expect(stripHtml('<p>Get a <a href="x">key</a>.</p><ul><li>One</li><li>Two</li></ul>')).toBe('Get a key.\n• One\n• Two')
  })
})

describe('parseSettingsSchema: a node path is a path field (planning#1111)', () => {
  const PATHS = {
    sections: [
      {
        id: 'folders',
        title: 'Folders',
        fields: [
          { type: 'text', key: 'where', label: 'Node', value: '' },
          { type: 'node-path', key: 'single', label: 'Path on this hub', node: { kind: 'hub' }, list: false, pick: 'directory', value: '/media/My Shows' },
          { type: 'node-path', key: 'bare', label: 'Bare' },
          { type: 'node-path', key: 'lines', label: 'Folders to walk', node: { kind: 'hub' }, list: true, listStorage: 'lines', value: '/a b\n/c' },
          { type: 'node-path', key: 'array', label: 'As array', node: { kind: 'fixed', nodeId: 'n1' }, list: true, listStorage: 'array', value: ['/a'] },
          { type: 'node-path', key: 'unstated', label: 'List, storage unstated', node: { kind: 'field', key: 'where' }, list: true },
        ],
      },
    ],
  }
  const schema = parseSettingsSchema(PATHS)!
  const byKey = Object.fromEntries(schema.sections[0]!.fields.map((f) => [f.key, f]))

  it('a single path holds the stored path, and nothing when none is stored', () => {
    expect(byKey['single']).toMatchObject({ kind: 'path', list: false, label: 'Path on this hub', initial: '/media/My Shows', node: { kind: 'hub' } })
    expect(byKey['bare']).toMatchObject({ kind: 'path', list: false, initial: '', node: { kind: 'hub' } })
  })

  it('a list keeps the shape it is stored in: lines byte for byte, an array by default', () => {
    expect(byKey['lines']).toMatchObject({ kind: 'path', list: true, listStorage: 'lines', initial: '/a b\n/c' })
    expect(byKey['array']).toMatchObject({ kind: 'path', list: true, listStorage: 'array', initial: ['/a'], node: { kind: 'fixed', nodeId: 'n1' } })
    expect(byKey['unstated']).toMatchObject({ kind: 'path', list: true, listStorage: 'array', initial: [], node: { kind: 'field', key: 'where' } })
  })

  it('resolves the node: the hub, a fixed node, or the one another field holds (the hub while it is unset)', () => {
    expect(pathNodeId({ kind: 'hub' }, {})).toBe('hub')
    expect(pathNodeId({ kind: 'fixed', nodeId: 'n1' }, {})).toBe('n1')
    expect(pathNodeId({ kind: 'field', key: 'where' }, { where: '' })).toBe('hub')
    expect(pathNodeId({ kind: 'field', key: 'where' }, { where: 'n2' })).toBe('n2')
  })

  it('a node held by a node-select sibling is the node the hub served for it, never silently the hub', () => {
    const fields = (value: unknown): unknown => ({
      sections: [
        { id: 'a', title: 'A', fields: [{ type: 'node-select', key: 'node', label: 'Node', ...(value === undefined ? {} : { value }) }] },
        { id: 'b', title: 'B', fields: [{ type: 'node-path', key: 'dir', label: 'Dir', node: { kind: 'field', key: 'node' } }] },
      ],
    })
    const nodeOf = (value: unknown): string | null => {
      const field = parseSettingsSchema(fields(value))!.sections[1]!.fields[0]!
      return field.kind === 'path' ? pathNodeId(field.node, {}) : null
    }
    expect(nodeOf('agent-7')).toBe('agent-7')
    // Unset means the hub, as in the admin form.
    expect(nodeOf(undefined)).toBe('hub')
    // Not a node id: nothing is browsed.
    expect(nodeOf({ id: 'agent-7' })).toBeNull()
  })

  it('a node field this form does not have leaves the node unknown', () => {
    const schema = parseSettingsSchema({ sections: [{ id: 'a', title: 'A', fields: [{ type: 'node-path', key: 'dir', label: 'Dir', node: { kind: 'field', key: 'nowhere' } }] }] })!
    const field = schema.sections[0]!.fields[0]!
    expect(field.kind === 'path' ? pathNodeId(field.node, { nowhere: 'n9' }) : 'not a path').toBeNull()
  })

  it('a chosen path is what a Save sends, and an untouched one is not sent', () => {
    const values = initialValues(schema)
    expect(buildPatch(schema, values, values)).toEqual({})
    expect(buildPatch(schema, values, { ...values, single: '/media/Shows', lines: '/a b\n/c\n/d', array: ['/a', '/b'] })).toEqual({
      single: '/media/Shows',
      lines: '/a b\n/c\n/d',
      array: ['/a', '/b'],
    })
  })
})

describe('a time of day and an action', () => {
  const field = (raw: Record<string, unknown>) => parseSettingsSchema({ sections: [{ id: 's', title: 'S', fields: [raw] }] })?.sections[0]?.fields[0]
  const textWith = (pattern: string) => field({ type: 'text', key: 't', label: 'T', pattern })

  it('is a time only when the pattern admits HH:MM and nothing else', () => {
    expect(textWith('^([01]\\d|2[0-3]):[0-5]\\d$')).toMatchObject({ kind: 'text', time: true })
    expect(textWith('([01]\\d|2[0-3]):[0-5]\\d')).toMatchObject({ time: true })
    for (const pattern of ['\\d{2}:\\d{2}', '.*', '^\\d+$', '([']) expect(textWith(pattern)).toMatchObject({ time: false })
    expect(field({ type: 'text', key: 't', label: 'T', placeholder: 'HH:MM' })).toMatchObject({ time: false })
  })

  it('keeps an action out of the values and of the patch', () => {
    const schema = parseSettingsSchema({ sections: [{ id: 's', title: 'S', fields: [{ type: 'addon-action-button', key: 'go', addonId: 'a', action: 'x', buttonLabel: 'Go' }] }] })
    expect(schema?.sections[0]?.fields[0]).toMatchObject({ kind: 'action', label: 'Go' })
    expect(schema === null ? null : initialValues(schema)).toEqual({})
  })

  it('leaves a button that names no addon to the admin UI', () => {
    expect(field({ type: 'addon-action-button', key: 'go', label: 'G', action: 'x', buttonLabel: 'Go' })).toMatchObject({ kind: 'unsupported' })
  })
})
