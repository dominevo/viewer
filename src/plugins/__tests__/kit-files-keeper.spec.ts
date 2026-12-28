import { beforeEach, describe, expect, it, vi } from 'vitest'

import { dropHubFiles, keepFilesOnlyOf } from '../kit-files-keeper.js'
import { createKitFiles, KeyedMutex, KitFilesHolders, type KitFiles, type KitFilesDeps } from '../kit-files-model.js'
import { createFakeFs, type FakeFs, type FsOp } from './kit-files-fake-fs.js'

const ROOT = 'file:///docs/kit-files/'
const NO_SCOPE = { ok: false, reason: 'unavailable', why: 'no-scope' }

let fs: FakeFs
let deps: KitFilesDeps
const filesOf = (userId: string, serverId = 'hub-a', namespace = 'chat'): KitFiles => createKitFiles(deps, { serverId, userId }, namespace)
/** Until the write is really at that step: before it, the file system was not touched yet. */
const reached = (op: FsOp): Promise<void> => vi.waitFor(() => expect(fs.calls.some((call) => call.op === op && call.path.includes('/ann/'))).toBe(true))
const paths = (): string[] => [...fs.files.keys()].map((path) => path.slice(ROOT.length)).sort()

beforeEach(async () => {
  fs = createFakeFs()
  deps = { fs, root: ROOT, mutex: new KeyedMutex(), holders: new KitFilesHolders() }
  await filesOf('ann').write('one', 'x')
  await filesOf('ann', 'hub-a', 'notes').write('two', 'x')
  await filesOf('Bob').write('mine', 'x')
  await filesOf('ann', 'hub-b').write('elsewhere', 'x')
  fs.calls.length = 0
})

describe('another person on the hub', () => {
  it('takes every folder but his, on that hub only', async () => {
    await keepFilesOnlyOf(deps, 'hub-a', 'Bob')
    expect(paths()).toEqual(['hub-a/$42ob/chat/mine', 'hub-b/ann/chat/elsewhere'])
    expect(await filesOf('Bob').read('mine')).toMatchObject({ ok: true })
  })

  it('keeps the files of the person who comes back', async () => {
    await keepFilesOnlyOf(deps, 'hub-a', 'ann')
    await keepFilesOnlyOf(deps, 'hub-a', 'ann')
    expect(await filesOf('ann').read('one')).toMatchObject({ ok: true })
  })

  it.each(['writeText', 'move'] as const)('waits for a write under way (%s): the folder does not come back', async (op) => {
    const gate = fs.hold(op, (path) => path.includes('/ann/'))
    const write = filesOf('ann').write('late', 'x')
    await reached(op)
    const keep = keepFilesOnlyOf(deps, 'hub-a', 'Bob')
    const queued = filesOf('ann').write('later', 'x')
    gate.release()
    expect(await write).toMatchObject({ ok: true })
    await keep
    expect(await queued).toEqual(NO_SCOPE)
    expect(await filesOf('ann').write('last', 'x')).toEqual(NO_SCOPE)
    expect(paths().filter((path) => path.startsWith('hub-a/ann'))).toEqual([])
  })

  it('lets the first person write again once he is the one signed in', async () => {
    await keepFilesOnlyOf(deps, 'hub-a', 'Bob')
    await keepFilesOnlyOf(deps, 'hub-a', 'ann')
    expect(await filesOf('ann').write('new', 'x')).toMatchObject({ ok: true })
    expect(await filesOf('Bob').read('mine')).toEqual(NO_SCOPE)
  })

  it('says a folder could not go, takes the others, and finds it again the next time', async () => {
    await filesOf('cleo').write('three', 'x')
    fs.failOn('remove', (path) => path.endsWith('/ann'), new Error('locked'))
    await expect(keepFilesOnlyOf(deps, 'hub-a', 'Bob')).rejects.toThrow('locked')
    expect(paths().filter((path) => path.startsWith('hub-a/cleo'))).toEqual([])
    expect(paths().filter((path) => path.startsWith('hub-a/ann'))).not.toEqual([])
    await keepFilesOnlyOf(deps, 'hub-a', 'Bob')
    expect(paths()).toEqual(['hub-a/$42ob/chat/mine', 'hub-b/ann/chat/elsewhere'])
  })

  it('never touches whoever signs in while the others are deleted', async () => {
    const gate = fs.hold('list', (path) => path === `${ROOT}hub-a/`)
    const first = keepFilesOnlyOf(deps, 'hub-a', 'ann')
    const second = keepFilesOnlyOf(deps, 'hub-a', 'Bob')
    gate.release()
    await Promise.all([first, second])
    expect(await filesOf('Bob').read('mine')).toMatchObject({ ok: true })
  })
})

describe('a removed hub', () => {
  it('goes whole, and only it; a late write does not bring it back', async () => {
    await dropHubFiles(deps, 'hub-a')
    expect(await filesOf('ann').write('late', 'x')).toEqual(NO_SCOPE)
    expect(paths()).toEqual(['hub-b/ann/chat/elsewhere'])
    expect(await fs.list(ROOT)).toEqual(['hub-b'])
  })

  it('stays when somebody signed in there before its turn came', async () => {
    const gate = fs.hold('writeText', (path) => path.includes('/ann/'))
    const write = filesOf('ann').write('slow', 'x')
    await reached('writeText')
    const drop = dropHubFiles(deps, 'hub-a')
    const back = keepFilesOnlyOf(deps, 'hub-a', 'Bob')
    gate.release()
    await Promise.all([write, drop, back])
    expect(await filesOf('Bob').read('mine')).toMatchObject({ ok: true })
  })
})
