// The Grids list was folded into the Wall (planning#1199): an old link or a stale
// notification to `/grids` opens the Wall, which picks its grid itself.
import { Redirect } from "expo-router";

export default function GridsTab() {
  return <Redirect href="/wall" />;
}
