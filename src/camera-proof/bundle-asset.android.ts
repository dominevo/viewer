/** Android's build of the camera page: a build has its platform written in (planning#909). */
import built from '../../assets/camera-proof/built-android.json'
import page from '../../assets/camera-proof/page-android.jsbundle'

export const proofBundleAsset: number = page
/** Whether this version of the app carries it: only the update job builds it. */
export const PROOF_BUILT: boolean = built.bytes > 0
