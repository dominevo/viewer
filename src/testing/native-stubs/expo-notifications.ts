/**
 * Mount harness stub: notifications never granted, no token. Calls are recorded
 * in `notificationsCalls` so a spec can assert what a screen did (or did not) ask.
 * Specs that need other answers `vi.mock` the module.
 */
export const notificationsCalls: string[] = []

export const getPermissionsAsync = async (): Promise<{ status: string; granted: boolean }> => {
  notificationsCalls.push('getPermissionsAsync')
  return { status: 'undetermined', granted: false }
}
export const requestPermissionsAsync = async (): Promise<{ status: string; granted: boolean }> => {
  notificationsCalls.push('requestPermissionsAsync')
  return { status: 'undetermined', granted: false }
}
export const getDevicePushTokenAsync = async (): Promise<{ type: string; data: string }> => {
  notificationsCalls.push('getDevicePushTokenAsync')
  return { type: 'ios', data: '' }
}
export const setNotificationHandler = (): void => {
  notificationsCalls.push('setNotificationHandler')
}
