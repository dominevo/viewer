// Design gallery (planning#1208), the sign-in-free door: a development run, or a web export built with
// EXPO_PUBLIC_DESIGN_GALLERY=1, shows it with no hub and no account. Any other build sends the visitor to the
// admin-only route, which checks the session. This route sits OUTSIDE the (app) group on purpose: that group
// is the auth and hub gate.
import { Redirect } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { DesignGalleryScreen } from "../../src/gallery/DesignGalleryScreen";

export default function DesignGalleryOpenRoute() {
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/design-gallery" />;
  return <DesignGalleryScreen />;
}
