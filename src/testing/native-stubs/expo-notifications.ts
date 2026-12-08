/** Mount harness stub: notifications never granted, no token. Specs that care `vi.mock` it. */
export const getPermissionsAsync = async (): Promise<{ status: string; granted: boolean }> => ({
  status: 'undetermined',
  granted: false,
})
export const requestPermissionsAsync = async (): Promise<{ status: string; granted: boolean }> => ({
  status: 'undetermined',
  granted: false,
})
export const getDevicePushTokenAsync = async (): Promise<{ type: string; data: string }> => ({
  type: 'ios',
  data: '',
})
export const setNotificationHandler = (): void => undefined
