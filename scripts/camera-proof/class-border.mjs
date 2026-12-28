/**
 * `instanceof` compares classes by identity. When the bundle carries its own copy of a class, an object made by the
 * shell's copy is not an instance of it, and the test quietly answers no. The fix is to share the class's module
 * (`SHELL_MODULES` in `src/camera-proof/shell-core.ts`).
 *
 * Read from the sources by class name, one level: a subclass is not followed.
 */
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

import { resolveOwn } from './viewer-resolve.mjs'

/** Classes the engine or the browser gives to both sides. */
const PLATFORM = /^(HTML\w*Element|Element|Node|File|Blob|SVG\w*|Event|\w+Event|Object|Function|URL|URLSearchParams|FormData|Headers|Request|Response|ReadableStream|DOMException)$/

function read(root, file) {
  const source = ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const facts = { declares: new Set(), makes: new Set(), tests: new Set(), imports: [] }
  const visit = (node) => {
    if (ts.isTypeNode(node)) return
    if (ts.isClassDeclaration(node) && node.name) facts.declares.add(node.name.text)
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) facts.makes.add(node.expression.text)
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && ts.isIdentifier(node.right)) facts.tests.add(node.right.text)
    const typeOnly = (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly === true) || (ts.isExportDeclaration(node) && node.isTypeOnly)
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && !typeOnly) facts.imports.push(node.moduleSpecifier.text)
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require') && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) facts.imports.push(node.arguments[0].text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return facts
}

/** The classes of ours that exist twice, are made on one side and tested on the other. */
export function brokenClasses({ root, shell, copied, platform }) {
  const known = new Map()
  const factsOf = (file) => {
    if (!known.has(file)) known.set(file, read(root, file))
    return known.get(file)
  }
  const own = (file) => /\.tsx?$/.test(file) && !file.includes('node_modules')
  const reached = new Set()
  const queue = [...shell]
  while (queue.length > 0) {
    const file = queue.pop()
    if (!own(file) || reached.has(file)) continue
    reached.add(file)
    for (const specifier of factsOf(file).imports) {
      const target = resolveOwn(root, join(root, file), specifier, platform)
      if (target !== null) queue.push(relative(root, target))
    }
  }
  const bundle = copied.filter(own)
  const by = (files, what, name) => [...files].find((file) => factsOf(file)[what].has(name))
  return bundle.flatMap((file) => (reached.has(file) ? [...factsOf(file).declares].map((name) => ({ file, name })) : [])).flatMap(({ file, name }) => {
    const [madeByShell, testedHere] = [by(reached, 'makes', name), by(bundle, 'tests', name)]
    if (madeByShell && testedHere) return [`${name} (${file}): made in the shell (${madeByShell}), tested in the bundle (${testedHere})`]
    const [madeHere, testedByShell] = [by(bundle, 'makes', name), by(reached, 'tests', name)]
    return madeHere && testedByShell ? [`${name} (${file}): made in the bundle (${madeHere}), tested in the shell (${testedByShell})`] : []
  })
}

export const ownClassNames = (root, files) => files.filter((file) => /\.tsx?$/.test(file)).flatMap((file) => [...read(root, file).declares])

/** Classes of copied packages that the built text tests and nobody decided about. esbuild numbers a repeated name. */
export function unknownPackageClasses(text, decided) {
  const names = [...text.matchAll(/\binstanceof ([A-Za-z_$][\w$]*)/g)].map((m) => m[1].replace(/\d+$/, ''))
  return [...new Set(names)].filter((name) => !(name in globalThis) && !PLATFORM.test(name) && !decided.has(name)).sort()
}
