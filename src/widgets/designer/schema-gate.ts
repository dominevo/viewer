/**
 * The one switch for the widget variants the hub's schema may not accept yet (planning#1412). The hub validates every
 * `viewer.widgets` write and refuses an enum value it does not know (a gauge style `full` / `zones`, a sparkline
 * `style`, a `scale`, a `trendWindow`), so the designer offers those variants only while this is `true`. It flips in
 * the same change that updates `@dominevo/types` to the release that carries them. Nothing else reads the hub's mind:
 * every other place (create-flow, trees, draft, validation) takes the answer as a parameter that defaults to this.
 */
export const HUB_SCHEMA_ACCEPTS_NEW_VARIANTS = false
