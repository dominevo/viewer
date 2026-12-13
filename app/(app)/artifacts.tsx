// Artifacts — the gallery of hub-produced media (timelapses, summary mosaics,
// and the clip / gif / still a notification rule cut). A stacked route in the
// (app) group, pushed OVER the tabs via the parent (app)/_layout.tsx Stack —
// kept so old deep links and bookmarks still land. The Library tab's Media
// section is the operator entry; Settings no longer links here (removed
// 2026-08-18 with the duplicate Cameras settings section).
// router.back() pops back to where it was opened.
//
// While the Library's Media section is off (`FEATURE_FLAGS.mediaLibrary`), the
// route redirects to the Library's Events page instead of showing the gallery.
import { Redirect } from "expo-router";
import { ArtifactsScreen } from "../../src/screens/artifacts/ArtifactsScreen";
import { mediaRouteRedirect } from "../../src/screens/library-sections";

export default function ArtifactsRoute() {
  const redirect = mediaRouteRedirect();
  if (redirect !== null) return <Redirect href={redirect} />;
  return <ArtifactsScreen />;
}
