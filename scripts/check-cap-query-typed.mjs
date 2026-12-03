#!/usr/bin/env node
/**
 * Ratchet: the number of UNTYPED hub calls in `src/` may only go down.
 *
 * `capQuery` / `capMutate` / `capMutateOrThrow` (`src/data/cap-query.ts`) are
 * typed from the generated cap definitions: router key → method → `z.input` /
 * `z.output`. A call that cannot be typed (a name only known as a `string`, a
 * router that is not a cap such as `auth`, an input that does not match yet)
 * goes through the `…Untyped` twin, which is greppable on purpose. This guard
 * counts those call sites, plus every call to the typed names inside
 * `src/plugins/` (the plugin kit forwards plain strings through the typed
 * names' string overload), and compares the count with the committed baseline:
 *
 *   - more than the baseline → fail: new code uses the typed form;
 *   - fewer than the baseline → fail too, until the baseline is lowered
 *     (`--update`), so the ratchet cannot be loosened again by a later change.
 *
 * Specs (`__tests__`) and `cap-query.ts` itself are not counted.
 *
 *   node scripts/check-cap-query-typed.mjs [--root <dir>] [--baseline <file>] [--update]
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at >= 0 && args[at + 1] !== undefined ? args[at + 1] : fallback
}
const root = option('--root', 'src')
const baselineFile = option('--baseline', 'scripts/cap-query-typed-baseline.json')
const update = args.includes('--update')

const UNTYPED = /\bcap(?:Query|Mutate|MutateOrThrow)Untyped\s*\(/g
const TYPED = /\bcap(?:Query|Mutate|MutateOrThrow)\s*\(/g

function sources(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue
      sources(full, out)
    } else if (/\.tsx?$/.test(entry) && entry !== 'cap-query.ts' && !/\.(spec|test)\.tsx?$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

/** Comments out: prose mentioning `capQuery(` is not a call. */
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')

const sites = []
for (const file of sources(root)) {
  const text = code(readFileSync(file, 'utf8'))
  const inPlugins = relative(root, file).split(sep)[0] === 'plugins'
  const found = [...text.matchAll(UNTYPED)].length + (inPlugins ? [...text.matchAll(TYPED)].length : 0)
  if (found > 0) sites.push({ file, found })
}
const count = sites.reduce((sum, s) => sum + s.found, 0)

if (update) {
  writeFileSync(baselineFile, JSON.stringify({ untyped: count }, null, 2) + '\n')
  console.log(`cap-query-typed: baseline set to ${count}`)
  process.exit(0)
}

const baseline = JSON.parse(readFileSync(baselineFile, 'utf8')).untyped
if (count > baseline) {
  console.error(`✘ untyped hub calls grew: ${count} > baseline ${baseline}\n`)
  for (const s of sites) console.error(`  ${s.file}: ${s.found}`)
  console.error(
    `\n  Call capQuery / capMutate / capMutateOrThrow with a router key and a method name\n` +
      `  (typed from @dominevo/types). Only a call that cannot be typed goes through the\n` +
      `  …Untyped twin, and then the baseline does not move: lower another call first.\n`,
  )
  process.exit(1)
}
if (count < baseline) {
  console.error(
    `✘ untyped hub calls shrank: ${count} < baseline ${baseline}. Lower it: node scripts/check-cap-query-typed.mjs --update`,
  )
  process.exit(1)
}
console.log(`✓ cap-query typed ratchet: ${count} untyped call(s), baseline ${baseline}`)
