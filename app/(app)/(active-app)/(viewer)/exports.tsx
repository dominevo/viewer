// Exports — an alias kept so an old bookmark or deep link does not 404 (the Library's Media gallery,
// where exports were listed, left the app on 2026-12-15). Lands on the Library's Events page.
import { Redirect } from "expo-router";

export default function ExportsRoute() {
  return <Redirect href="/events" />;
}
