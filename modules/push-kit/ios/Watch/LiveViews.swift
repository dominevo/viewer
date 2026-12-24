import SwiftUI

/// The Live page of the long look: the still as a poster until the viewer taps, then frames. A tap on a playing
/// picture opens the full-screen view; every other tap is the tile's own (start, wake, retry).
struct LivePaneView: View {
  @ObservedObject var live: WatchLiveModel
  @ObservedObject var talk: WatchTalkModel
  @ObservedObject var listen: WatchListenModel
  let poster: CGImage?
  /// The full-screen sheet is up; the host knows, so it never closes under it.
  @Binding var fullScreen: Bool

  var body: some View {
    ZStack {
      WatchPalette.background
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
      if let mark { CatalogGlyph(key: mark, side: 20).foregroundStyle(WatchPalette.onPicture) }
      if let notice = live.notice {
        Text(notice).font(.caption2).multilineTextAlignment(.center).padding(4)
          .background(WatchPalette.scrim, in: RoundedRectangle(cornerRadius: 6))
      }
    }
  }

  private var mark: String? {
    switch live.phase {
    case .notStarted(let asleep): return asleep ? "moon" : "play"
    case .failed: return "triangle-alert"
    case .capped: return "play"
    default: return nil
    }
  }
}

/// Full-screen live (planning#1342): the picture is drawn under the system bars and the controls live IN them
/// (planning#1350), so nothing of ours is laid out over the picture. At 1x the 16:9 picture sits centred between the
/// bars; zoomed it fills the screen and the bars, which have no background, ride above it. The Digital Crown zooms
/// (1x to 3x; above 1.5x the hub is asked for the larger picture); a drag pans a zoomed picture, clamped to its bounds
/// and reset when the zoom returns to 1. The long look's Crown stays the system's; this screen takes it.
struct LiveFullScreenView: View {
  @ObservedObject var live: WatchLiveModel
  @ObservedObject var talk: WatchTalkModel
  @ObservedObject var listen: WatchListenModel
  /// The tile's `talk` flag, known before any session opens; the session's own flag takes over once it is there.
  var tileTalk: Bool?
  @Environment(\.dismiss) private var dismiss
  @State private var zoom = 1.0
  @State private var showingActions = false
  @State private var pan = WatchPan.zero
  /// The pan the running drag started from.
  @State private var panStart: WatchPan?

  var body: some View {
    GeometryReader { proxy in
      let width = Double(proxy.size.width)
      let height = Double(proxy.size.height)
      ZStack {
        WatchPalette.background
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
    .ignoresSafeArea()
    .focusable()
    .digitalCrownRotation($zoom, from: 1, through: WatchLiveWire.maxZoom, by: 0.05, sensitivity: .medium)
    .onChange(of: zoom) { _, value in live.zoomChanged(to: value) }
    .onTapGesture { if live.phase != .playing { live.tap() } }
    .modifier(LiveSceneForwarder(live: live, listen: listen))
    .toolbar { bars }
    .toolbarBackground(.hidden, for: .navigationBar, .bottomBar)
    // watchOS has no `Menu`: the actions come up as a confirmation dialog.
    .confirmationDialog(WatchRowText.text(.more), isPresented: $showingActions) {
      Button(WatchLiveText.text(.resetZoom)) { zoom = 1 }
    }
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

  /// Every control is a system toolbar item. Top bar: back in the sheet's own close slot (ours replaces the system's
  /// button, where the system puts it on every watch size) and, only while it has an action, the actions menu.
  /// Bottom bar: listen on the left, talk on the right, a notice between them. Each button keeps its own disc, the
  /// bars having no background.
  @ToolbarContentBuilder private var bars: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      CornerButton(icon: "chevron-left", label: WatchLiveText.text(.back)) { dismiss() }
    }
    if zoom > 1 {
      ToolbarItem(placement: .topBarTrailing) {
        CornerButton(icon: "ellipsis", label: WatchRowText.text(.more)) { showingActions = true }
      }
    }
    ToolbarItemGroup(placement: .bottomBar) {
      if live.audio != nil || listen.wanted { ListenButton(live: live, talk: talk, listen: listen) }
      Spacer(minLength: 0)
      notices
      Spacer(minLength: 0)
      if WatchTalkText.offersTalk(
        talk.phase, available: WatchTalkText.talkAvailable(tile: tileTalk, session: live.sessionTalk))
      {
        TalkButton(talk: talk)
      }
    }
  }

  /// A notice from the talk or listen session, in the middle of the bottom bar: between the two buttons, off the
  /// picture at 1x and far from the clock.
  private var notices: some View {
    VStack(spacing: 2) {
      ForEach([talk.notice, listen.notice].compactMap { $0 }, id: \.self) { notice in
        Text(notice).font(.system(size: 10)).foregroundStyle(WatchPalette.color(WatchPalette.palette.warning))
          // The bar offers one line; the words take up to three and shrink before they are cut (40 mm).
          .multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.7)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, 4).padding(.vertical, 2)
          .background(WatchPalette.scrim, in: RoundedRectangle(cornerRadius: 6))
      }
    }
  }
}

/// A round control that may sit over the picture: a dim disc and a white glyph, 36 pt, so it stays legible on any
/// frame.
struct CornerButton: View {
  let icon: String
  let label: String
  /// The disc colour; the dim default, or a palette colour while the control is engaged.
  var fill: Color = WatchPalette.scrim
  var ink: Color = WatchPalette.color(WatchPalette.palette.onPicture)
  var enabled = true
  let action: () -> Void

  static let side: CGFloat = 36

  var body: some View {
    Button(action: action) { Self.face(icon: icon, fill: fill, ink: ink) }
      .buttonStyle(.plain)
      .disabled(!enabled)
      .opacity(enabled ? 1 : 0.4)
      .accessibilityLabel(label)
  }

  static func face(
    icon: String, fill: Color = WatchPalette.scrim, ink: Color = WatchPalette.color(WatchPalette.palette.onPicture)
  ) -> some View {
    CatalogGlyph(key: icon, side: 16).foregroundStyle(ink)
      .frame(width: side, height: side).background(fill, in: Circle())
  }
}

/// The listen toggle, across the bottom bar from the talk button: shown only when the session has audio. Muted while
/// talking.
struct ListenButton: View {
  @ObservedObject var live: WatchLiveModel
  @ObservedObject var talk: WatchTalkModel
  @ObservedObject var listen: WatchListenModel

  var body: some View {
    CornerButton(
      icon: listen.wanted ? "volume-x" : "volume-2",
      label: listen.wanted ? WatchListenText.text(.stop) : WatchListenText.text(.listen),
      fill: listen.wanted ? WatchPalette.danger : WatchPalette.scrim
    ) { listen.toggle(audio: live.audio, talking: talk.isActive) }
  }
}

struct TalkButton: View {
  @ObservedObject var talk: WatchTalkModel

  var body: some View {
    CornerButton(
      icon: talking ? "square" : "mic", label: talk.buttonTitle,
      fill: talking ? WatchPalette.danger : WatchPalette.primary,
      ink: WatchPalette.color(talking ? WatchPalette.palette.dangerOn : WatchPalette.palette.primaryOn),
      enabled: talk.buttonEnabled, action: talk.toggle)
  }

  private var talking: Bool {
    if case .talking = talk.phase { return true }
    return false
  }
}
