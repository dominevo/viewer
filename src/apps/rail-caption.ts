import type { StyleProp, TextStyle, ViewStyle } from 'react-native'

/** A name drawn beside a rail control while the rail is expanded; the whole row is the control's press target. */
export interface RailCaption {
  readonly text: string
  readonly rowStyle: StyleProp<ViewStyle>
  readonly textStyle: StyleProp<TextStyle>
}
