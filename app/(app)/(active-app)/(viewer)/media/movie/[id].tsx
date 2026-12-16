import { useLocalSearchParams } from "expo-router";
import { MediaMovieScreen } from "../../../../../../src/media/MediaMovieScreen";

export default function MediaMovieRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <MediaMovieScreen movieId={id} />;
}
