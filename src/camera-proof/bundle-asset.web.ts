/** The browser's build of the camera page (planning#909). */
import built from '../../assets/camera-proof/built-web.json'
import page from '../../assets/camera-proof/page-web.jsbundle'

export const proofBundleAsset: number = page
/** Whether this version of the app carries it: only the update job builds it. */
export const PROOF_BUILT: boolean = built.bytes > 0
