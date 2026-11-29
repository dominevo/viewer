/**
 * The hub browse on the WEB: there is no mDNS in a browser, so there is no
 * browser and the suggestions stay hidden. The native module is only imported
 * by `hub-discovery.native.ts`, never from here.
 */
import type { HubBrowser } from './hub-discovery-model.js'

export const createHubBrowser: (() => HubBrowser) | null = null
