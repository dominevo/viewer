// The kit's parts for a file screen (text, image, menu) drawn from fixtures (planning#1577), for screenshots:
// the same sign-in-free door as the design gallery (a development run, or a web export built with
// EXPO_PUBLIC_DESIGN_GALLERY=1); any other build redirects. `?view=log|long|small|note|image|menu`. It reaches no hub.
import { Redirect, useLocalSearchParams } from "expo-router";
import { galleryOpenWithoutSignIn } from "../../src/gallery/gallery-exposure";
import { FileScreensShotScreen, type FileShotView } from "../../src/plugins/fixtures/FileScreensShotScreen";

const VIEWS: readonly FileShotView[] = ["log", "long", "small", "note", "image", "menu"];

export default function FileScreensShotRoute() {
  const params = useLocalSearchParams<{ view?: string }>();
  const open = galleryOpenWithoutSignIn({
    dev: typeof __DEV__ !== "undefined" && __DEV__,
    flag: process.env.EXPO_PUBLIC_DESIGN_GALLERY,
  });
  if (!open) return <Redirect href="/" />;
  return <FileScreensShotScreen view={VIEWS.find((v) => v === params.view) ?? "log"} />;
}
