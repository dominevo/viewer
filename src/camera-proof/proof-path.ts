/** The address the camera page opens on, as the bundle's root gets it (planning#909). Pure. */

const ROUTE = '/camera/'

export interface ProofCamera {
  readonly deviceId: number
  /** The recorded instant to open on. */
  readonly atMs: number | null
  readonly carried: boolean
}

/** The camera a path names, or `null`. */
export function cameraOfPath(path: string): ProofCamera | null {
  const [name = '', query = ''] = path.split('?')
  const id = name.startsWith(ROUTE) ? name.slice(ROUTE.length) : ''
  if (!/^\d+$/.test(id)) return null
  const params = new URLSearchParams(query)
  const atMs = Number(params.get('at'))
  return { deviceId: Number(id), atMs: Number.isFinite(atMs) && atMs > 0 ? atMs : null, carried: params.has('carried') }
}

/** The path that names this camera. */
export function pathOfCamera({ deviceId, atMs, carried }: ProofCamera): string {
  const params = new URLSearchParams()
  if (atMs !== null) params.set('at', String(atMs))
  if (carried) params.set('carried', '1')
  const query = params.toString()
  return `${ROUTE}${deviceId}${query === '' ? '' : `?${query}`}`
}
