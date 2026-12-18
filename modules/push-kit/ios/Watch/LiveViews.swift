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
    .modifier(LiveSceneForwarder(live: live, listen: listen))
  }
}

/// Forwards the scene phase to the live model (wrist down pauses video, wrist up resumes); the timing rules are the
/// machine's. Both the pane and the full-screen view carry it: a repeated call changes nothing.
private struct LiveSceneForwarder: ViewModifier {
  @Environment(\.scenePhase) private var scenePhase
  let live: WatchLiveModel
  @ObservedObject var listen: WatchListenModel

  func body(content: Content) -> some View {
    content
      .onChange(of: scenePhase) { _, phase in
        live.sceneChanged(active: phase == .active, keepSession: listen.wanted)
      }
      .onChange(of: listen.wanted) { _, wanted in
        if !wanted, scenePhase != .active { live.listeningEnded() }
      }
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
    }
  }

  private var mark: String? {
    switch live.phase {
    case .notStarted(let asleep): return asleep ? "moon.zzz.fill" : "play.fill"
    case .failed: return "exclamationmark.triangle.fill"
    case .capped: return "play.fill"
    default: return nil
    }
  }
}

/// Full-screen live (planning#1342): the picture full width at the top (safe area ignored), a fixed bar under it with
/// only Listen and Talk. The Digital Crown zooms (1x to 3x; above 1.5x the hub is asked for the larger picture); a drag
/// pans a zoomed picture, clamped to its bounds and reset when the zoom returns to 1. The long look's Crown stays the
/// system's; this screen takes it.
struct LiveFullScreenView: View {
  @ObservedObject var live: WatchLiveModel
  @ObservedObject var talk: WatchTalkModel
  @ObservedObject var listen: WatchListenModel
  /// The tile's `talk` flag, known before any session opens; the session's own flag takes over once it is there.
  var tileTalk: Bool?
  @State private var zoom = 1.0
  @State private var pan = WatchPan.zero
  /// The pan the running drag started from.
  @State private var panStart: WatchPan?

  var body: some View {
    VStack(spacing: 0) {
      GeometryReader { proxy in
        let width = Double(proxy.size.width)
        let height = Double(proxy.size.height)
        ZStack {
          Color.black
          LivePicture(image: live.frame, dimmed: live.phase != .playing)
            .scaleEffect(zoom)
            .offset(x: pan.x, y: pan.y)
          LiveOverlay(live: live)
        }
        .frame(width: proxy.size.width, height: proxy.size.height)
        .clipped()
        .contentShape(Rectangle())
        .gesture(
          DragGesture(minimumDistance: 4)
            .onChanged { drag in
              guard zoom > 1 else { return }
              let start = panStart ?? pan
              panStart = start
              pan = WatchPan.dragged(
                from: start, translation: (Double(drag.translation.width), Double(drag.translation.height)), zoom: zoom,
                width: width, height: height)
            }
            .onEnded { _ in panStart = nil }
        )
        .onChange(of: zoom) { _, value in
          // The overflow shrinks with the zoom: an old offset is pulled back inside, and 1x resets it.
          pan = pan.clamped(zoom: value, width: width, height: height)
        }
      }
      .ignoresSafeArea(edges: [.top, .horizontal])
      HStack(alignment: .center, spacing: 4) {
        if live.audio != nil || listen.wanted { ListenButton(live: live, talk: talk, listen: listen) }
        if WatchTalkText.offersTalk(talk.phase, available: WatchTalkText.talkAvailable(tile: tileTalk, session: live.sessionTalk)) {
          TalkButton(talk: talk)
        }
      }
      .frame(maxWidth: .infinity)
      .padding(.vertical, 2)
    }
    .focusable()
    .digitalCrownRotation($zoom, from: 1, through: WatchLiveWire.maxZoom, by: 0.05, sensitivity: .medium)
    .onChange(of: zoom) { _, value in live.zoomChanged(to: value) }
    .onTapGesture { if live.phase != .playing { live.tap() } }
    .modifier(LiveSceneForwarder(live: live, listen: listen))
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
