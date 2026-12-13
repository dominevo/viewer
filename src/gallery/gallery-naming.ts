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

/**
 * The design-file layer name on web, as the `data-figma-name` attribute (`dataSet` of react-native-web; native
 * ignores it). Spread onto a `View`; the value is exactly the visible label.
 */
export function figmaProps(name: string): { readonly dataSet: { readonly figmaName: string } } {
  return { dataSet: { figmaName: name } }
}

/** Entries grouped by component, in first-seen order: one frame per component around its variants. */
export function groupByComponent<T extends { readonly component: string }>(entries: readonly T[]): readonly { readonly component: string; readonly entries: readonly T[] }[] {
  const groups = new Map<string, T[]>()
  for (const entry of entries) groups.set(entry.component, [...(groups.get(entry.component) ?? []), entry])
  return [...groups].map(([component, list]) => ({ component, entries: list }))
}
