import ActivityKit
import SwiftUI
import WidgetKit

/// The Live Activity: Lock Screen, Dynamic Island, and the small family iOS mirrors to the Watch and CarPlay. It opens the
/// sealed content with the phone's push key each time iOS draws it; nothing readable is stored.
struct DominevoLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: DominevoLiveAttributes.self) { context in
      LiveCardView(sealed: context.state, isStale: context.isStale)
    } dynamicIsland: { context in
      let card = LiveCardReader.read(context.state, surface: "island", isStale: context.isStale)
      let now = Date()
      // The Island is always black.
      let paint = LiveCardReader.lead(card, palette: .dark, isStale: context.isStale, now: now)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          LiveTile(paint: paint, side: 40).padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          LiveExpandedTrailing(paint: paint, now: now).frame(maxHeight: .infinity)
        }
        DynamicIslandExpandedRegion(.bottom) {
          LiveExpandedBottom(paint: paint, now: now)
        }
      } compactLeading: {
        LiveCompactLeading(paint: paint)
      } compactTrailing: {
        LiveCompactTrailing(paint: paint, now: now)
      } minimal: {
        LiveRing(paint: paint, now: now)
      }
      .keylineTint(paint.fill)
    }
    .supplementalActivityFamilies([.small])
  }
}

private struct LiveCardView: View {
  let sealed: LiveSealed
  let isStale: Bool
  @Environment(\.activityFamily) private var family
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let now = Date()
    let palette: Palette = scheme == .dark ? .dark : .light
    if family == .small {
      let card = LiveCardReader.read(sealed, surface: "small", isStale: isStale)
      LiveSmallCard(paint: LiveCardReader.lead(card, palette: palette, isStale: isStale, now: now), now: now)
    } else {
      card(palette: palette, now: now).activityBackgroundTint(palette.surface.swiftUI).activitySystemActionForegroundColor(palette.foreground.swiftUI)
    }
  }

  @ViewBuilder
  private func card(palette: Palette, now: Date) -> some View {
    switch LiveCardReader.read(sealed, surface: "lock", isStale: isStale) {
    case .unreadable: LiveUnreadableCard(palette: palette)
    case .document(let document):
      let rows = document.items.map { LiveCardReader.paint($0, document: document, palette: palette, isStale: isStale, now: now) }
      if rows.count == 1, let row = rows.first {
        LiveTimeCard(paint: row, now: now)
      } else {
        LiveListCard(
          rows: rows, more: document.more > 0 ? LiveWords().text("more", ["count": String(document.more)]) : nil, palette: palette, now: now)
      }
    }
  }
}

private enum LiveCardReader {
  private static let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "live", source: "nce")

  /// Opens the content and says once per content and surface how it went: the trial's answer to "can this surface read it, also
  /// on a locked phone". Never what is in it.
  static func read(_ sealed: LiveSealed, surface: String, isStale: Bool) -> LiveCard {
    guard let config = try? PushKitConfig.load() else { return .unreadable(.keychain) }
    let card = LiveCard.open(sealed: sealed.e, fingerprint: sealed.f, resolver: PushKeyResolver(config: config))
    let content = String(LiveActivityId.of(sealedAttributes: sealed.e).prefix(8))
    if WidgetLogOnce.first("live|\(surface)|\(content)|\(card.outcome)|\(isStale)") {
      log.info("live: card drawn", ["surface": surface, "content": content, "outcome": card.outcome, "stale": isStale])
      log.flush()
    }
    return card
  }

  static func paint(_ item: LiveItem, document: LiveDocument, palette: Palette, isStale: Bool, now: Date) -> LivePaint {
    let look = LiveLook.make(item, document: document, now: now, isStale: isStale)
    let images = (try? PushKitConfig.load()).flatMap { BucketImageStore(config: $0) }
    return LivePaint(look: look, palette: palette, picture: look.imageId.flatMap { images?.url(for: $0) })
  }

  /// The one row the Island and the Watch have room for.
  static func lead(_ card: LiveCard, palette: Palette, isStale: Bool, now: Date) -> LivePaint {
    if case .document(let document) = card, let item = document.lead {
      return paint(item, document: document, palette: palette, isStale: isStale, now: now)
    }
    return LivePaint(look: .unreadable(), palette: palette)
  }
}
