// Grid size editor (planning#1211): per-camera size factors on snapshots, one
// draft, Done saves once. Pushed OVER the grid view from the layout menu.
import { useLocalSearchParams } from "expo-router";
import { GridSizesScreen } from "../../../../../../src/screens/GridSizesScreen";

export default function GridSizesRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!id) return null;
  return <GridSizesScreen gridId={id} />;
}
