/** The built camera page as a file of the app: part of the update, so signed with it (planning#909). */
import built from '../../assets/camera-proof/built-ios.json'
import page from '../../assets/camera-proof/page-ios.jsbundle'

export const proofBundleAsset: number = page
/** Whether this version of the app carries it: only the update job builds it. */
export const PROOF_BUILT: boolean = built.bytes > 0
