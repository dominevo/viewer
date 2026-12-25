/**
 * What people chose for the VALUE and the CONTROLS of their rows (planning#1543), as a document of its own beside the
 * rest of the camera preferences.
 *
 * The store holds one document; the account holds two records. An app from before these choices reads the camera
 * preferences without them and writes the whole record back, which would take them from every device of the account.
 * It neither reads nor writes a namespace it does not know, so there they stay.
 *
 * Pure: every function returns a new document.
 */
import type { AppCameraPrefs, CameraPref } from '../store/camera-prefs-store.js'
import {
  EMPTY_ACCESSORY_PREFS,
  isEmptyAccessoryPrefs,
  parseAccessoryPrefs,
  type AccessoryCustomisation,
  type CameraAccessoryPrefs,
} from './accessory-prefs.js'

type RowChoice = Pick<AccessoryCustomisation, 'choice' | 'noControls'>

/** By camera id, then by device id. */
export type RowChoices = Readonly<Record<string, Readonly<Record<string, RowChoice>>>>

type ById = CameraAccessoryPrefs['byId']

function choicePart({ choice, noControls }: AccessoryCustomisation): RowChoice | null {
  if (choice === undefined && noControls !== true) return null
  return { ...(choice === undefined ? {} : { choice }), ...(noControls === true ? { noControls } : {}) }
}

function choicesOf(byId: ById): Readonly<Record<string, RowChoice>> {
  return Object.fromEntries(
    Object.entries(byId).flatMap(([id, entry]) => {
      const part = choicePart(entry)
      return part === null ? [] : [[id, part]]
    }),
  )
}

export function rowChoicesOf(prefs: AppCameraPrefs): RowChoices {
  return Object.fromEntries(
    Object.entries(prefs.byId).flatMap(([camera, pref]) => {
      const choices = choicesOf(pref.accessories?.byId ?? {})
      return Object.keys(choices).length === 0 ? [] : [[camera, choices]]
    }),
  )
}

/** One camera's rows with `raw` as their choices, whatever they had. */
function accessoriesWith(accessories: CameraAccessoryPrefs, raw: unknown): CameraAccessoryPrefs {
  const chosen = choicesOf(parseAccessoryPrefs({ byId: raw })?.byId ?? {})
  const ids = [...new Set([...Object.keys(accessories.byId), ...Object.keys(chosen)])]
  const byId: Record<number, AccessoryCustomisation> = {}
  for (const id of ids) {
    const { choice: _choice, noControls: _noControls, ...rest } = accessories.byId[Number(id)] ?? {}
    const entry: AccessoryCustomisation = { ...rest, ...chosen[id] }
    if (Object.keys(entry).length > 0) byId[Number(id)] = entry
  }
  return { ...accessories, byId }
}

/** `prefs` with exactly the choices of `raw` (untrusted: it may come from the account); `{}` takes them all out. */
export function withRowChoices(prefs: AppCameraPrefs, raw: unknown): AppCameraPrefs {
  const source = new Map<string, unknown>(typeof raw === 'object' && raw !== null ? Object.entries(raw) : [])
  const cameras = [...new Set([...Object.keys(prefs.byId), ...source.keys()])].filter((key) => Number.isInteger(Number(key)))
  const byId: Record<number, CameraPref> = {}
  for (const camera of cameras) {
    const { accessories: held, ...rest } = prefs.byId[Number(camera)] ?? {}
    const accessories = accessoriesWith(held ?? EMPTY_ACCESSORY_PREFS, source.get(camera))
    const pref: CameraPref = isEmptyAccessoryPrefs(accessories) ? rest : { ...rest, accessories }
    if (Object.keys(pref).length > 0) byId[Number(camera)] = pref
  }
  return { ...prefs, byId }
}
