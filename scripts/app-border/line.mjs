/**
 * Where the line runs between Cameras and the Shell (planning#909, stage 6).
 *
 * Cameras' own are:
 *  - its routes, `CAMERA_ROUTES`: they leave with it;
 *  - its folders, `CAMERA_FOLDERS`: live and the player, recording, clips, events and library, faces, plates, scenes,
 *    training frames, grids, the notification rules and the alerts;
 *  - its screens and cards in folders that hold everybody's, `CAMERA_FILES`.
 *
 * The Shell's are:
 *  - every module in `SHELL_MODULES` (`src/camera-proof/shell-core.ts`), also one in a camera folder: it holds state
 *    or a class that `instanceof` compares, and a second copy would be a second truth;
 *  - every other folder. `components/snapshot` and `timeline` are there because the device pages, the widgets
 *    and the kit's timeline draw them too; `audio` because everything with a sound asks it for its turn. `data`, `store`, `lib`, `hooks`, `components/ui` and `shared` are common ground: Cameras copies
 *    from them what holds no state, so a helper both sides need goes there.
 *
 * A file of common ground that only Cameras reaches, and no module of the Shell, goes with Cameras and needs no entry here.
 * What may not grow is the other direction: the Shell importing a file of Cameras (`check-app-border.mjs`).
 * One import of that kind is allowed, and no other: the app entry asks for `CAMERA_CONTRIBUTIONS`, where Cameras fills
 * the Shell's places (`src/shell/contributions.ts`). It goes away with Cameras, whose bundle makes the same call.
 */
const VIEWER = 'app/(app)/(active-app)/(viewer)/'

const CAMERA_ROUTES = /^(\(tabs\)\/.+|(alerts|camera|grid|retrain|rule|summary-rule|timelapse-rule)\/.+|artifacts\.tsx|exports\.tsx|settings\/(alarm|cameras|notifications)\.tsx)$/

const CAMERA_FOLDERS = [
  'src/alerts',
  'src/cameras',
  'src/clips',
  'src/components/camera',
  'src/components/cameras',
  'src/components/events',
  'src/components/faces',
  'src/components/grid',
  'src/components/notifications',
  'src/components/plates',
  'src/components/review',
  'src/events',
  'src/grid',
  'src/grid-embed',
  'src/live',
  'src/playback-overlay',
  'src/recording',
  'src/retrain',
  'src/screens/alerts',
  'src/screens/camera-detail',
  'src/screens/events',
  'src/screens/faces',
  'src/screens/notifications',
  'src/screens/plates',
  'src/screens/retrain',
  'src/screens/scenes',
]

const CAMERA_FILES = /^src\/(screens\/((Call|CameraDetail|Cameras|CamerasManage|Events|GridBuilder|GridView|Library|Settings|Wall)Screen(\.web)?\.tsx|cameras-[\w-]+\.ts|library-sections\.ts)|screens\/settings\/ViewingSegment\.tsx|components\/CameraCard\w*\.tsx|camera-proof\/entry\.tsx)$/

/** The file the app starts from, before any route. */
export const APP_ENTRY = 'index.js'

/** The file by which Cameras fills the Shell's places. `APP_ENTRY` imports it, nothing else of the Shell may. */
export const CAMERA_CONTRIBUTIONS = 'src/cameras/contributions.ts'

export const isEntry = (file) => file === APP_ENTRY || file.startsWith('app/')

export const isCameraRoute = (file) => file.startsWith(VIEWER) && CAMERA_ROUTES.test(file.slice(VIEWER.length))

/** The camera folder a file is in, or `null`. */
export const cameraFolder = (file) => CAMERA_FOLDERS.find((folder) => file.startsWith(`${folder}/`)) ?? null

/** Is this file on Cameras' side of the line? `shellModules` are the files of `SHELL_MODULES`. */
export function isCameraFile(file, shellModules) {
  if (shellModules.has(file)) return false
  return isCameraRoute(file) || cameraFolder(file) !== null || CAMERA_FILES.test(file)
}
