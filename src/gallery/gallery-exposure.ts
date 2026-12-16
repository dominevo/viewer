/**
 * Whether the design gallery (planning#1208) may open WITHOUT a sign-in.
 *
 * A designer runs the viewer locally with no hub: a development run (`__DEV__`), or a web export built
 * with `EXPO_PUBLIC_DESIGN_GALLERY=1`. Any other build — the one a hub serves — keeps the gallery behind
 * an admin session (`app/(app)/(active-app)/(viewer)/design-gallery.tsx`). Pure: the route reads the two inputs where Metro
 * can inline them.
 */
export const DESIGN_GALLERY_FLAG_ON = '1'

export interface GalleryExposureInput {
  /** A development run. */
  readonly dev: boolean
  /** The value of `EXPO_PUBLIC_DESIGN_GALLERY` the bundle was built with. */
  readonly flag: string | undefined
}

export function galleryOpenWithoutSignIn(input: GalleryExposureInput): boolean {
  return input.dev || input.flag === DESIGN_GALLERY_FLAG_ON
}
