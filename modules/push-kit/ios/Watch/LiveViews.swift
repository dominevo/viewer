import SwiftUI

/// The Live page of the long look: the still as a poster until the viewer taps, then frames. A tap on a playing
/// picture opens the full-screen view; every other tap is the tile's own (start, wake, retry).
struct LivePaneView: View {
  @ObservedObject var live: WatchLiveModel
  @ObservedObject var talk: WatchTalkModel
  @ObservedObject var listen: WatchListenModel
  let poster: CGImage?
  @State private var fullScreen = false

  var body: some View {
    ZStack {
      Color.black
      LivePicture(image: live.frame ?? poster, dimmed: live.phase != .playing)
      LiveOverlay(live: live)
    }
    .clipShape(RoundedRectangle(cornerRadius: 8))
    .contentShape(Rectangle())
    .onTapGesture { if !live.tap() && live.phase == .playing { fullScreen = true } }
    .sheet(isPresented: $fullScreen) { LiveFullScreenView(live: live, talk: talk, listen: listen) }
  }
}

private struct LivePicture: View {
  let image: CGImage?
  let dimmed: Bool

  var body: some View {
    if let image {
      Image(decorative: image, scale: 1).resizable().scaledToFit().opacity(dimmed ? 0.35 : 1)
    }
  }
}

/// What sits over the picture for a phase: the words, a spinner while connecting, the mark of the state.
private struct LiveOverlay: View {
  @ObservedObject var live: WatchLiveModel

  var body: some View {
    ZStack {
      if case .connecting = live.phase { ProgressView() }
      if let mark { Image(systemName: mark).font(.title3).foregroundStyle(Color.white) }
      if let notice = live.notice {
        Text(notice).font(.caption2).multilineTextAlignment(.center).padding(4)
          .background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 6))
      }
      if live.phase == .playing {
        Text(MediaText.text(.live)).font(.system(size: 9, weight: .bold)).padding(.horizontal, 4)
          .background(Color.red, in: Capsule()).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          .padding(4)
      }
    }
  }

  private var mark: String? {
    switch live.phase {
    case .notStarted(let asleep): return asleep ? "moon.zzz.fill" : "play.fill"
    case .failed: return "exclamationmark.triangle.fill"
    default: return nil
    }
  }
}

/// Edge-to-edge live with the Digital Crown on the zoom (1x to 3x; above 1.5x the hub is asked for the larger picture)
/// and the push-to-talk button. The long look's Crown stays the system's; this screen takes it.
struct LiveFullScreenView: View {
  @ObservedObject var live: WatchLiveModel
  @ObservedObject var talk: WatchTalkModel
  @ObservedObject var listen: WatchListenModel
  @State private var zoom = 1.0

  var body: some View {
    ZStack(alignment: .bottom) {
      Color.black.ignoresSafeArea()
      LivePicture(image: live.frame, dimmed: live.phase != .playing)
        .scaleEffect(zoom)
        .clipped()
      LiveOverlay(live: live)
      HStack(alignment: .bottom, spacing: 4) {
        if live.audio != nil || listen.wanted { ListenButton(live: live, talk: talk, listen: listen) }
        if WatchTalkText.offersTalk(talk.phase) { TalkButton(talk: talk) }
      }
    }
    .focusable()
    .digitalCrownRotation($zoom, from: 1, through: WatchLiveWire.maxZoom, by: 0.05, sensitivity: .medium)
    .onChange(of: zoom) { _, value in live.zoomChanged(to: value) }
    .onTapGesture { if live.phase != .playing { live.tap() } }
    .onDisappear {
      talk.sceneEnded()
      listen.sceneEnded()
    }
    .onChange(of: live.audio) { _, _ in syncListen() }
    .onChange(of: live.phase) { _, _ in syncListen() }
    .onChange(of: talk.phase) { _, _ in syncListen() }
  }

  private func syncListen() {
    listen.sync(audio: live.audio, phase: live.phase, talking: talk.isActive)
  }
}

/// The listen toggle, beside the talk button: shown only when the session has audio. Muted while talking.
struct ListenButton: View {
  @ObservedObject var live: WatchLiveModel
  @ObservedObject var talk: WatchTalkModel
  @ObservedObject var listen: WatchListenModel

  var body: some View {
    VStack(spacing: 2) {
      if let notice = listen.notice {
        Text(notice).font(.system(size: 10)).foregroundStyle(Color.orange).multilineTextAlignment(.center)
      }
      Button { listen.toggle(audio: live.audio, talking: talk.isActive) } label: {
        Label(
          listen.wanted ? WatchListenText.text(.stop) : WatchListenText.text(.listen),
          systemImage: listen.wanted ? "speaker.slash.fill" : "speaker.wave.2.fill"
        ).font(.footnote)
      }
      .tint(listen.wanted ? Color.red : Color.accentColor)
    }
    .padding(.bottom, 2)
  }
}

struct TalkButton: View {
  @ObservedObject var talk: WatchTalkModel

  var body: some View {
    VStack(spacing: 2) {
      if let notice = talk.notice {
        Text(notice).font(.system(size: 10)).foregroundStyle(Color.orange).multilineTextAlignment(.center)
      }
      Button(action: talk.toggle) {
        Label(talk.buttonTitle, systemImage: talking ? "stop.fill" : "mic.fill").font(.footnote)
      }
      .tint(talking ? Color.red : Color.accentColor)
      .disabled(!talk.buttonEnabled)
    }
    .padding(.bottom, 2)
  }

  private var talking: Bool {
    if case .talking = talk.phase { return true }
    return false
  }
}
