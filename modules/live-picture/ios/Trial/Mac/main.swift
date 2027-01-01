import AVFoundation
import Foundation

@_silgen_name("trialRenderedSound")
func trialRenderedSound(_ playedMs: UnsafeMutablePointer<Double>, _ silentMs: UnsafeMutablePointer<Double>, _ longestMs: UnsafeMutablePointer<Double>, _ holes: UnsafeMutablePointer<Int>)

/// The trial on this Mac, with no window: one view of the generated camera with its tone, a line a second of what
/// really left the sound renderer, then the view's own line. The same environment names as the simulator's trial app.
let environment = ProcessInfo.processInfo.environment
func number(_ name: String) -> Double? { Double(environment[name] ?? "") }
var way = TrialHub.Way()
way.jitterMs = Int(number("TRIAL_JITTER_MS") ?? 0)
way.drift = number("TRIAL_DRIFT") ?? 0
way.soundLagMs = Int(number("TRIAL_SOUND_LAG_MS") ?? 100)
way.stallMs = Int(number("TRIAL_STALL_MS") ?? 0)
way.soundBurstMs = Int(number("TRIAL_SOUND_BURST_MS") ?? 0)
way.soundBurstOverMs = Int(number("TRIAL_SOUND_BURST_OVER_MS") ?? 0)
way.stalls = Int(number("TRIAL_STALLS") ?? 0)
way.burstPictures = way.soundBurstMs > 0 ? 100 : 20
let run = TrialRun()
var second = 0
func heardEachSecond() {
  DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
    var played = 0.0, silent = 0.0, longest = 0.0, holes = 0
    trialRenderedSound(&played, &silent, &longest, &holes)
    second += 1
    print(String(format: "rendered s=%d playedMs=%.0f silentMs=%.0f longestSilenceMs=%.0f holes=%d rate=%.4f waitMs=%d", second, played, silent, longest, holes, run.surface.rate, run.waitedMs))
    heardEachSecond()
  }
}
heardEachSecond()
run.run(codec: .h264, seconds: number("TRIAL_SECONDS") ?? 12, way: way, soundAfter: number("TRIAL_SOUND_AFTER") ?? 0, muteAt: number("TRIAL_MUTE_AT"), unmuteAt: number("TRIAL_UNMUTE_AT"), toneLevel: Float(number("TRIAL_TONE_LEVEL") ?? 0.02)) { result in
  print(result?.line ?? "live-picture trial: no encoder here")
  exit(0)
}
dispatchMain()
