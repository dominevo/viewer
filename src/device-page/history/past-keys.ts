/**
 * The query root of a device's past (planning#1422). What it holds is what one person may read, so
 * `PER_SESSION_QUERY_PREFIXES` drops it when the session changes. Apart from the hooks, so the session code imports a constant.
 */
export const DEVICE_PAST_ROOT = ['v2', 'device-past'] as const
/**
 * What a device page reads beside the device's own state and holds for a while: batteries, totals of a day, links. Apart from
 * `cap-status`, which a change of nearly any device reads again. An administrator is told more, so a session's own too.
 */
export const DEVICE_EXTRAS_ROOT = ['v2', 'device-page-extras'] as const
