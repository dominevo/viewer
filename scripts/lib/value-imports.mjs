/**
 * The specifiers a source file needs when it RUNS: imports, re-exports, `import()` and `require()`.
 * What the compiler removes is left out: `import type`, and an import whose every name is a `type`.
 */
import ts from 'typescript'

export function parseSource(fileName, source) {
  return ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}

const allTypes = (named) => named !== undefined && (ts.isNamedImports(named) || ts.isNamedExports(named)) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly)

function typeOnly(node) {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly || allTypes(node.exportClause)
  const clause = node.importClause
  return clause !== undefined && (clause.isTypeOnly || (clause.name === undefined && allTypes(clause.namedBindings)))
}

/** The specifier this node asks for when the file runs, or `null`. */
export function valueSpecifier(node) {
  if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && !typeOnly(node)) return node.moduleSpecifier.text
  if (!ts.isCallExpression(node)) return null
  const asks = node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')
  return asks && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) ? node.arguments[0].text : null
}

export function valueImports(fileName, source) {
  const found = []
  const visit = (node) => {
    const specifier = valueSpecifier(node)
    if (specifier !== null) found.push(specifier)
    ts.forEachChild(node, visit)
  }
  visit(parseSource(fileName, source))
  return found
}
