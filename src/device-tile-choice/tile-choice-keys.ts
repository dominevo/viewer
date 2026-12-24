/**
 * The query root of what the hub offers to choose for a device's tile (planning#1420). An operator-only answer, held
 * per session: `PER_SESSION_QUERY_PREFIXES` drops it when the session changes. Kept apart from the hooks so the
 * session code imports a constant, not the screen's data layer.
 */
export const TILE_CHOICE_ROOT = ['v2', 'device-tile-choice'] as const
