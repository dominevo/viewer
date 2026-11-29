/**
 * The hub browse on iOS / Android: `react-native-zeroconf` over
 * `_dominevo._tcp`. iOS needs `NSBonjourServices` and the local-network usage
 * string (`app.config.ts`); Android declares the multicast permission through
 * the module's own manifest. A native-only file: Metro picks it over
 * `hub-discovery.ts` off the web, so the web bundle never imports the module.
 */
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

export const createHubBrowser: (() => HubBrowser) | null = () => {
  const zeroconf = new Zeroconf()
  return {
    start: ({ onService, onError }) => {
      zeroconf.on('resolved', (service) => onService(toMdnsService(service)))
      zeroconf.on('error', (error) => onError(error))
      zeroconf.scan(HUB_MDNS_SERVICE_TYPE, HUB_MDNS_PROTOCOL, 'local.')
    },
    stop: () => {
      zeroconf.removeAllListeners()
      zeroconf.stop()
    },
  }
}
