/**
 * The one Back control (planning#915): the ‹ chevron, no text. The frame's inner bar, the web
 * app strip and the floating back over a grid's non-wall states all draw THIS, so the glyph, the
 * hit target and the accessible name cannot drift between them.
 */
import React from "react";
import { Pressable, type StyleProp, type ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";

import { hapticTap } from "../lib/haptics.js";
import { ChevronLeft } from "../lib/icons.js";
import { useTheme } from "../theme/theme-provider.js";
import { BAR_BACK_HIT } from "./bar-fit.js";

const ICON_SIZE = 22;

export function ShellBackButton({
  onPress,
  testID,
  size = BAR_BACK_HIT,
  style,
}: {
  readonly onPress: () => void;
  readonly testID?: string;
  /** Hit box side; a host thinner than the bar's 44 (the web strip) passes its own height. */
  readonly size?: number;
  /** Placement in the host row (an offset, a margin); the hit box is fixed here. */
  readonly style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        hapticTap();
        onPress();
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={t("common.back")}
      style={[
        { width: size, height: size, alignItems: "center", justifyContent: "center" },
        style,
      ]}
    >
      <ChevronLeft size={ICON_SIZE} color={colors.foreground} />
    </Pressable>
  );
}
