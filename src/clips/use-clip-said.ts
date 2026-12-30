/**
 * use-clip-said: what the clip on the frame says of itself over the hub's own live connection (planning#1368): what it
 * allows, and how fast it plays. It goes before what the hub says of the camera's clips in general, field by field.
 * Over WebRTC nobody says it, and then everything is as the camera's answer has it.
 */
import { useCallback, useMemo, useState } from 'react'

import type { ClipAllowsReport, ClipRateReport } from '../recording/recording-messages.js'
import type { ClipControlsView } from './clip-controls.js'

export interface ClipSaid {
  /** The camera's controls, with what this clip said of itself. */
  readonly controls: ClipControlsView
  /** `false`: it cannot go back to its start, and only a press opens it again. */
  readonly canLoop: boolean
  /** The speed it has. `null`: it did not say, and it has the one that was chosen. */
  readonly rate: number | null
  readonly reportAllows: (report: ClipAllowsReport) => void
  readonly reportRate: (report: ClipRateReport) => void
  /** A person chose a speed: until the clip answers, that one is shown. */
  readonly chooseRate: () => void
  /** Another clip, or the same one opened again. */
  readonly forget: () => void
}

export function withClipSaid(ofCamera: ClipControlsView, said: ClipAllowsReport | null): ClipControlsView {
  if (said === null || (said.seekBack === undefined && said.rates === undefined)) return ofCamera
  const { seekBack, rates } = said
  return {
    presence: 'present',
    controls: {
      ...ofCamera.controls,
      // Its bar takes a jump also where no picture follows the finger: it goes where the finger lets go.
      ...(seekBack === undefined ? {} : { seek: seekBack ? 'free' : 'forward', scrub: true }),
      ...(rates === undefined ? {} : { rates }),
    },
  }
}

export function useClipSaid(stageClipId: string | null, ofCamera: ClipControlsView): ClipSaid {
  const [allows, reportAllows] = useState<ClipAllowsReport | null>(null)
  const [speed, reportRate] = useState<ClipRateReport | null>(null)
  const said = allows !== null && allows.clipId === stageClipId ? allows : null
  const controls = useMemo(() => withClipSaid(ofCamera, said), [ofCamera, said])
  const chooseRate = useCallback((): void => reportRate(null), [])
  const forget = useCallback((): void => {
    reportAllows(null)
    reportRate(null)
  }, [])
  return {
    controls,
    canLoop: said?.seekBack !== false,
    rate: speed !== null && speed.clipId === stageClipId ? speed.rate : null,
    reportAllows,
    reportRate,
    chooseRate,
    forget,
  }
}
