import { useLocalSearchParams } from "expo-router";
import { MediaSeriesScreen } from "../../../../src/media/MediaSeriesScreen";

export default function MediaSeriesRoute() {
  const { id, season } = useLocalSearchParams<{ id: string; season?: string }>();
  const parsed = season === undefined ? NaN : Number.parseInt(season, 10);
  return <MediaSeriesScreen seriesId={id} season={Number.isFinite(parsed) ? parsed : null} />;
}
