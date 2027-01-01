/**
 * use-held-boot-script: the boot script stays what the loaded page booted with (planning#1794).
 *
 * A page reads it when it loads and never again, but the web view resets its bridge for a new one and drops what the page
 * says meanwhile. Under the app's own picture the page asks for a ticket at the very press that changes the screen, and
 * that question was lost: every recording started 1.5 s late.
 */
import { useState } from 'react'

/** @param document changes when the web view loads a page anew. */
export function useHeldBootScript(script: string | undefined, isHeld: boolean, document: string): string | undefined {
  const [held, setHeld] = useState({ document, script })
  if (held.document !== document || (held.script === undefined && script !== undefined)) setHeld({ document, script })
  return isHeld ? (held.script ?? script) : script
}
