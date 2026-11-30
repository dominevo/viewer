/**
 * The hub browse on iOS / Android: `react-native-zeroconf` over
 * `_dominevo._tcp`. iOS needs `NSBonjourServices` and the local-network usage
 * string (`app.config.ts`); Android declares the multicast permission through
 * the module's own manifest. A native-only file: Metro picks it over
 * `hub-discovery.ts` off the web, so the web bundle never imports the module.
 */
import { NativeModules } from 'react-native'
import Zeroconf from 'react-native-zeroconf'
import {
  HUB_MDNS_PROTOCOL,
  HUB_MDNS_SERVICE_TYPE,
  type HubBrowser,
  type MdnsService,
} from './hub-discovery-model.js'

function toMdnsService(service: {
  name: string
  host: string
  port: number
  addresses: string[]
  txt: Record<string, string>
}): MdnsService {
  return {
    name: service.name,
    host: service.host,
    port: service.port,
    addresses: service.addresses,
    txt: service.txt,
  }
}

/**
 * An OTA reaches binaries built BEFORE this module was linked: there the
 * native side is absent and `new Zeroconf()` throws. Importing the JS wrapper
 * is safe, so the check is the native module itself, and `null` means "no
 * browse here" (the section stays hidden, never "No hub found").
 */
const browseAvailable = NativeModules.RNZeroconf != null

const browser = (): HubBrowser => {
  const zeroconf = new Zeroconf()
  return {
    start: ({ onService, onError }) => {
      zeroconf.on('resolved', (service) => onService(toMdnsService(service)))
      zeroconf.on('error', (error) => onError(error))
      // Android 17+ gates the LAN behind ACCESS_LOCAL_NETWORK. On iOS this starts a listener
      // that advertises on this service type, so the scan resolves the phone itself: the
      // model refuses that service (`parseHubService`).
      void zeroconf.checkLocalNetworkAccess({ type: HUB_MDNS_SERVICE_TYPE }).catch(() => 'unknown')
      zeroconf.scan(HUB_MDNS_SERVICE_TYPE, HUB_MDNS_PROTOCOL, 'local.')
    },
    stop: () => {
      zeroconf.removeAllListeners()
      // The constructor subscribed its DeviceEventEmitter listeners: without
      // this each search leaks them.
      zeroconf.removeDeviceListeners()
      zeroconf.stop()
    },
  }
}

export const createHubBrowser: (() => HubBrowser) | null = browseAvailable ? browser : null
