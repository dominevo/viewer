// @vitest-environment jsdom
/**
 * The system as a render reads it (planning#1757), run through the React Compiler: the app is built with it and the
 * other specs are not, so a render that keeps the first system it saw is green there and wrong on the phone.
 */
import { act, renderHook } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { useState } from 'react'
import * as compilerRuntime from 'react/compiler-runtime'
import { describe, expect, it } from 'vitest'

interface FakeSystem { readonly serverUrl: string }
interface FakeController { getSystem(): FakeSystem | null }
interface Connection { readonly controller: FakeController; readonly state: string }
/** A list, so that the compiler has something of its own to keep. */
type UrlHook = () => readonly (string | null)[]

const here = createRequire(join(process.cwd(), 'package.json'))
const babel = createRequire(here.resolve('babel-preset-expo'))('@babel/core')

function compiled(source: string): string {
  const out = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    filename: 'hook.ts',
    parserOpts: { plugins: ['typescript'] },
    plugins: [
      [here.resolve('babel-plugin-react-compiler'), { target: '19' }],
      here.resolve('@babel/plugin-transform-typescript'),
      here.resolve('@babel/plugin-transform-modules-commonjs'),
    ],
  })
  return String(out.code)
}

/** The hook `useUrl` of `source`, as the app would run it: its body was compiled, or this proves nothing. */
function hookOf(source: string, useConnection: () => Connection): UrlHook {
  const code = compiled(`import { useConnection } from './connection'\n${source}`)
  if (!code.includes('react/compiler-runtime')) throw new Error('the compiler left the hook alone')
  const exported: { useUrl?: UrlHook } = {}
  new Function('exports', 'require', code)(exported, (name: string) => (name === './connection' ? { useConnection } : compilerRuntime))
  if (exported.useUrl === undefined) throw new Error('no hook')
  return exported.useUrl
}

const LIVE = readFileSync(join(process.cwd(), 'src/connection/use-live-system.ts'), 'utf8').replace(/^import type .*$/m, 'type SystemController = any')
const READS_LIVE = `${LIVE}
export function useUrl() { const { controller } = useConnection(); return [useLiveSystem(controller)?.serverUrl ?? null] }`
const READS_DIRECTLY = 'export function useUrl() { const { controller } = useConnection(); return [controller.getSystem()?.serverUrl ?? null] }'

/** What a hook mounted before the first connect answers then, once connected, and after the route moved. */
function answers(source: string): readonly (string | null)[] {
  let system: FakeSystem | null = null
  let move: (state: string) => void = () => undefined
  const controller: FakeController = { getSystem: () => system }
  const useConnection = (): Connection => {
    const [state, setState] = useState('connecting')
    move = setState
    return { controller, state }
  }
  const { result } = renderHook(hookOf(source, useConnection))
  const [before = null] = result.current
  system = { serverUrl: 'https://one.example' }
  act(() => move('connected'))
  const [connected = null] = result.current
  system = { serverUrl: 'https://two.example' }
  act(() => move('connecting'))
  return [before, connected, ...result.current]
}

describe('the system read during a render, compiled as the app is', () => {
  it('is the one of now, also in what was mounted before the first connect', () => {
    expect(answers(READS_LIVE)).toEqual([null, 'https://one.example', 'https://two.example'])
  })

  it('is kept from the first render when the controller is asked directly, which is what the guard refuses', () => {
    expect(answers(READS_DIRECTLY)).toEqual([null, null, null])
  })
})
