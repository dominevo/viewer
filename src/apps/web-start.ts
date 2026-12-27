/**
 * Side effect at boot, before any route or redirect runs: a page opened AT the cameras asked for them, while the web
 * root only starts there (planning#1685). See `launch-acts.ts`.
 */
import { Platform } from 'react-native'

import { namesCameras, noteCamerasAsked } from './launch-acts.js'

if (Platform.OS === 'web' && typeof window !== 'undefined' && namesCameras(window.location.pathname)) noteCamerasAsked()
