import { useLocalSearchParams } from "expo-router";
import { MediaSeriesScreen } from "../../../../../../src/media/MediaSeriesScreen";
import { parseSeasonParam } from "../../../../../../src/media/media-series";

export default function MediaSeriesRoute() {
  const { id, season } = useLocalSearchParams<{ id: string; season?: string }>();
  return <MediaSeriesScreen seriesId={id} season={parseSeasonParam(season)} />;
}
