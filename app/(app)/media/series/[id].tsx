import { useLocalSearchParams } from "expo-router";
import { MediaSeriesScreen } from "../../../../src/media/MediaSeriesScreen";

export default function MediaSeriesRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <MediaSeriesScreen seriesId={id} />;
}
