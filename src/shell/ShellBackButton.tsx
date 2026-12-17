/**
 * The one Back control (planning#915): the ‹ chevron, no text. The frame's inner bar, the web
 * app strip, a toolbar row and the floating back over a grid's non-wall states all draw THIS, so
 * the glyph, the hit target and the accessible name cannot drift between them.
 *
 * Back is its OWN glass disc (`GLASS_BAR.height`), separate from the bar of actions on the other
 * side of the title (planning#1302). `plain` is the bare chevron pulled into the gutter: the camera
 * detail's bar keeps it, its Back sits beside a pill of left actions.
 */
import React from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";

import { GlassButton } from "../components/ui/GlassButton.js";
import { hapticTap } from "../lib/haptics.js";
import { ChevronLeft } from "../lib/icons.js";
import { useTheme } from "../theme/theme-provider.js";
import { GLASS_BAR, SPACING } from "../theme/tokens.js";
import { BAR_BACK_HIT, BAR_ICON } from "./bar-fit.js";

/** A plain chevron's placement in a bar or toolbar: pulled to the left edge. */
const BAR_BACK_STYLE = { marginLeft: -SPACING.sm } as const;

export function ShellBackButton({
  onPress,
  testID,
  plain = false,
  style,
}: {
  readonly onPress: () => void;
  readonly testID?: string;
  /** The bare chevron instead of the glass disc. */
  readonly plain?: boolean;
  /** Placement in the host row (an offset, a margin); the hit box is fixed here. */
  readonly style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const { t } = useTranslation();
  const { colors } = useTheme();
  if (!plain) {
    return (
      <View style={style}>
        <GlassButton
          testID={testID}
          label={t("common.back")}
          size={GLASS_BAR.height}
          onPress={onPress}
        >
          <ChevronLeft size={GLASS_BAR.glyph} color={colors.foreground} />
        </GlassButton>
      </View>
    );
  }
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
        { width: BAR_BACK_HIT, height: BAR_BACK_HIT, alignItems: "center", justifyContent: "center" },
        BAR_BACK_STYLE,
        style,
      ]}
    >
      <ChevronLeft size={BAR_ICON} color={colors.foreground} />
    </Pressable>
  );
}
