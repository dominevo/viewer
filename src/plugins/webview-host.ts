/**
 * webview-host — `react-native-webview` as a plugin may require it (host API 5). The package has no
 * web build, so on the web the load fails by name and the registry turns it into the plugin's
 * "not available in this build" error; the plugin renders DOM there instead.
 */
export function webviewFor(platform: string, real: () => object): object {
  if (platform === 'web') throw new Error('react-native-webview has no web build; render DOM on web') // i18n-ok: logged diagnostic, never drawn
  return real()
}
