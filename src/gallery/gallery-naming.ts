/**
 * The names of the design gallery (planning#1208). A block is named `Component / Variant=…, State=…`:
 * the visible label and the id a capture tool reads are both derived from it, so a layer in a design
 * file and a block on screen can never disagree.
 */

/** `Button / Variant=primary, State=disabled`. */
export function galleryName(component: string, variant: string, state: string): string {
  return `${component} / Variant=${variant}, State=${state}`
}

/** The stable `testID` / `nativeID` of a name: lower case, every run of other characters one dash. */
export function galleryId(name: string): string {
  return `gallery-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
}
