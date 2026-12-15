// Artifacts — the Library's Media gallery left the app (2026-12-15): the Notifications app's Activity
// lists every export and notification file. The route stays so an old bookmark or deep link does not
// 404; it lands on the Library's Events page.
import { Redirect } from "expo-router";

export default function ArtifactsRoute() {
  return <Redirect href="/events" />;
}
