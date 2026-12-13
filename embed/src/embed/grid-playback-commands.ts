/**
 * The timeline verbs a grid page implements, named to the host in its `ready`
 * report. A host whose page does not name them draws no timeline clock: a
 * control that sends commands nobody takes is worse than none.
 */
export const GRID_PLAYBACK_COMMANDS: readonly string[] = [
  'scrubStart',
  'scrubTo',
  'scrubCommit',
  'seek',
  'setRate',
  'goLive',
]
