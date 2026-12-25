/**
 * The query root of a device's past (planning#1422). What it holds is what one person may read, so
 * `PER_SESSION_QUERY_PREFIXES` drops it when the session changes. Apart from the hooks, so the session code imports a constant.
 */
export const DEVICE_PAST_ROOT = ['v2', 'device-past'] as const
