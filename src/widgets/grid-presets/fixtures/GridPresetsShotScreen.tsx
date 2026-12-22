// i18n-ok-file: dev-only screen for the grid screenshots (planning#1431)
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { useTheme } from "../../../theme/theme-provider.js";
import { GridPresetEditor } from "../GridPresetEditor.js";
import { GridPresetsPage } from "../GridPresetsPage.js";
import { GridPresetsFixtureHub } from "../use-grid-presets.js";
import {
  COMPACT_MEDIUM,
  fixtureHubClient,
  LARGE_EXTENDED,
} from "./fixture-hub.js";

export type GridShotView = "list" | "editor" | "compact";

const noop = (): void => undefined;

/** The real grids list or editor, fed by fixtures: no hub, no sign-in. Opened only through `app/dev/grid-presets.tsx`. */
export function GridPresetsShotScreen({
  view,
}: {
  readonly view: GridShotView;
}): React.JSX.Element {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  const [client] = useState(fixtureHubClient);
  const { colors } = useTheme();
  return (
    <QueryClientProvider client={queryClient}>
      <GridPresetsFixtureHub.Provider value={client}>
        <View style={[styles.page, { backgroundColor: colors.background }]}>
          {view === "list" ? <GridPresetsPage onBack={noop} /> : null}
          {view === "editor" ? (
            <GridPresetEditor
              initial={LARGE_EXTENDED}
              initialSlot={2}
              onClose={noop}
            />
          ) : null}
          {view === "compact" ? (
            <GridPresetEditor initial={COMPACT_MEDIUM} onClose={noop} />
          ) : null}
        </View>
      </GridPresetsFixtureHub.Provider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
