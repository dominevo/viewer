/** The monospace face for code, logs and ids. A font family is not a colour or a size: the one place the kit names it. */
import { Platform, type TextStyle } from 'react-native'

export function mono(): Pick<TextStyle, 'fontFamily'> {
  // i18n-ok: a font name, not text
  return { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }
}
