/** Whether the person switched doorbell calls on for this Android phone (planning#1756). Off until he does. */
import AsyncStorage from '@react-native-async-storage/async-storage'

export const DOORBELL_CALLS_STORAGE_KEY = 'dominevo.v2.doorbell-calls-enabled'

export async function getDoorbellCallsEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(DOORBELL_CALLS_STORAGE_KEY)) === 'true'
}

export async function setDoorbellCallsEnabled(enabled: boolean): Promise<void> {
  if (enabled) await AsyncStorage.setItem(DOORBELL_CALLS_STORAGE_KEY, 'true')
  else await AsyncStorage.removeItem(DOORBELL_CALLS_STORAGE_KEY)
}
