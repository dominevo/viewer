/**
 * Whether a hub update-URL override is saved natively. The native override
 * survives relaunches, so this flag is how a switched-off app knows there is
 * something to clear — and how a build with nothing set stays silent.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'

export const HUB_UPDATES_OVERRIDE_KEY = '@dominevo/v2/hub-updates-override'

export async function readOverrideSaved(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(HUB_UPDATES_OVERRIDE_KEY)) === '1'
  } catch {
    return false
  }
}

export async function writeOverrideSaved(saved: boolean): Promise<void> {
  try {
    if (saved) await AsyncStorage.setItem(HUB_UPDATES_OVERRIDE_KEY, '1')
    else await AsyncStorage.removeItem(HUB_UPDATES_OVERRIDE_KEY)
  } catch {
    // The flag only saves a redundant native call; losing it is not an error.
  }
}
