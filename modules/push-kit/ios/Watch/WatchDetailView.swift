import SwiftUI

/// A device's detail page (planning#1342, #1382): the hero (the big glyph, whose tap is the primary action through the
/// same confirm flow as the lists), then the facts, the badges and every row with its controls. Values are edited with watch-native
/// controls (a Toggle, a Picker, a Stepper the Digital Crown drives); a control the hub gates behind the phone's lock
/// asks on the confirm sheet, as the lists do. Every word is the hub's, in the watch's language.
struct WatchDeviceDetailView: View {
  @StateObject private var model: WatchDetailModel

  /// `focus`: the continuous control a secondary's swipe button asked for; the page scrolls to it once the detail is read.
  init(deviceId: Int, poolTile: WatchTile?, choiceFrom: Int? = nil, focus: WatchSecondaryKind? = nil, hub: WatchHubTarget = .active) {
    _model = StateObject(wrappedValue: WatchDetailModel(deviceId: deviceId, poolTile: poolTile, choiceFrom: choiceFrom, focus: focus, hub: hub))
  }

  var body: some View {
    content
      .navigationTitle(model.heroTile.map { WatchFavouritesModel.shared.displayName($0) } ?? "")
      .refreshButton(refreshing: model.refreshing) { model.manualRefresh() }
      .detailPage(model)
  }

  @ViewBuilder private var content: some View {
    if let hero = model.heroTile, model.state.status == .loading || model.state.status == .shown || model.state.detail != nil {
      ScrollViewReader { proxy in
        List {
          TileRow(controller: model.heroController, tile: hero, hero: true)
            .listRowBackground(Color.clear)
            .tileConfirmSheet(model.heroController)
          DetailUnderHero(model: model)
          // The favourites are the shown hub's: a device of another hub has no star here.
          if model.isOnShownHub(WatchPairingStatus.shared.activeHubId) { FavouriteToggle(deviceId: model.deviceId, favourites: .shared) }
        }
        .goingToFocus(model, proxy)
      }
    } else {
      ScrollView { DetailNotice(model: model).padding(.horizontal, 4) }
    }
  }
}

extension View {
  /// What a page that draws a device's detail needs around it: the read on appearing, the end of its work on leaving and
  /// the question of a control that asks first.
  func detailPage(_ model: WatchDetailModel) -> some View {
    sheet(
      item: Binding(get: { model.confirming }, set: { model.confirming = $0 }), onDismiss: { model.cancel() }
    ) { command in
      ControlConfirmSheet(model: model, command: command)
    }
    .onAppear { model.load() }
    .onDisappear { model.sceneEnded() }
  }
}

extension View {
  /// Scrolls to the control a swipe button asked for, once the detail holds it and the list has drawn its rows (a scroll
  /// in the turn the detail arrives finds no such row yet). On appearing too: with no tile to draw first, the list appears
  /// with the detail already in it.
  func goingToFocus(_ model: WatchDetailModel, _ proxy: ScrollViewProxy) -> some View {
    func go() {
      guard let id = model.takeFocus() else { return }
      DispatchQueue.main.async { withAnimation { proxy.scrollTo(id, anchor: .center) } }
    }
    return onAppear { go() }.onChange(of: model.focus) { go() }.onChange(of: model.state.detail) { go() }
  }
}

/// Everything that stands under a hero: the facts, the badges and the rows once they were read, else the wait or why
/// they were not. The device's page and a container's page draw the same one.
struct DetailUnderHero: View {
  @ObservedObject var model: WatchDetailModel
  /// Other devices follow on the page, so an empty detail needs no word of its own.
  var hasMoreBelow = false

  var body: some View {
    if let detail = model.state.detail {
      DetailBody(model: model, detail: detail, saysEmpty: !hasMoreBelow)
    } else {
      DetailNotice(model: model)
    }
  }
}

/// Why there is no detail to draw: still being read, not there, not allowed, or a hub that did not answer.
private struct DetailNotice: View {
  @ObservedObject var model: WatchDetailModel

  var body: some View {
    switch model.state.status {
    case .loading: ProgressView().frame(maxWidth: .infinity)
    case .missing: Text(WatchDetailText.text(.missing)).font(.footnote).foregroundStyle(WatchPalette.muted)
    case .unauthorized:
      CatalogLabel(WatchRowText.text(.controlsUnavailable), key: "smartphone").font(.footnote).foregroundStyle(WatchPalette.muted)
    case .unavailable, .shown:
      VStack(alignment: .leading, spacing: 8) {
        Text(WatchRowText.text(.didNotRespond)).font(.footnote).foregroundStyle(WatchPalette.muted)
        Button(WatchRowText.text(.retry)) { model.load() }
      }
    }
  }
}

/// The favourite star at the bottom of the page (planning#1382): the same toggle the row's swipe and menu run.
struct FavouriteToggle: View {
  @ObservedObject private var favourites: WatchFavouritesModel
  let deviceId: Int

  init(deviceId: Int, favourites: WatchFavouritesModel) {
    self.deviceId = deviceId
    _favourites = ObservedObject(wrappedValue: favourites)
  }

  var body: some View {
    let isFavourite = favourites.isFavourite(deviceId)
    Button { favourites.toggle(deviceId) } label: {
      CatalogLabel(WatchHomeText.text(isFavourite ? .unfavourite : .favourite), key: isFavourite ? "star-off" : "star")
        .frame(maxWidth: .infinity)
    }
    .tint(WatchPalette.role(.favourite))
  }
}

private struct DetailBody: View {
  @ObservedObject var model: WatchDetailModel
  let detail: WatchDetail
  let saysEmpty: Bool

  var body: some View {
    let badges = detail.badgesToDraw
    ForEach(detail.facts) { fact in
      HStack(spacing: 6) {
        if let icon = fact.icon { CatalogGlyph(key: icon, side: 14) }
        Text(fact.text).font(.caption2).fixedSize(horizontal: false, vertical: true)
      }
      .foregroundStyle(WatchPalette.tone(fact.tone))
    }
    if !badges.isEmpty {
      HStack(spacing: 10) {
        ForEach(badges) { badge in
          HStack(spacing: 3) {
            CatalogGlyph(key: badge.icon, side: 14)
            Text(badge.value.map { WatchControlMath.format($0, unit: "%") } ?? badge.label).font(.caption2)
          }
          .foregroundStyle(WatchPalette.tone(badge.tone))
        }
      }
    }
    ForEach(detail.rows) { row in DetailRowView(model: model, row: row) }
    if saysEmpty, detail.isEmpty {
      Text(WatchDetailText.text(.nothingToShow)).font(.caption2).foregroundStyle(WatchPalette.muted)
    }
  }
}

private struct DetailRowView: View {
  @ObservedObject var model: WatchDetailModel
  let row: WatchDetailRow

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 6) {
        CatalogGlyph(key: row.icon, side: 16).foregroundStyle(WatchPalette.primary)
        if let label = row.label { Text(label).font(.footnote.weight(.semibold)) }
      }
      if let status = row.status { Text(status).font(.caption2).foregroundStyle(WatchPalette.muted) }
      if !row.pills.isEmpty {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 56), spacing: 4, alignment: .leading)], alignment: .leading, spacing: 4) {
          ForEach(Array(row.pills.enumerated()), id: \.offset) { _, pill in
            HStack(spacing: 2) {
              if let icon = pill.icon { CatalogGlyph(key: icon, side: 10) }
              Text(pill.text).font(.caption2).lineLimit(1)
            }
            .foregroundStyle(WatchPalette.tone(pill.tone))
          }
        }
      }
      ForEach(row.controls) { control in
        ControlView(model: model, control: control)
        if let line = WatchDetailText.line(of: model.board.phase(of: control.id)) {
          Text(line).font(.caption2).foregroundStyle(
            model.board.phase(of: control.id) == .running(unlocked: false) || model.board.phase(of: control.id) == .running(unlocked: true)
              ? WatchPalette.muted : WatchPalette.danger)
        }
      }
    }
    .padding(.vertical, 2)
  }
}

private struct ControlView: View {
  @ObservedObject var model: WatchDetailModel
  let control: WatchDetailControl

  private var busy: Bool {
    switch model.board.phase(of: control.id) {
    case .running, .confirming: return true
    case .idle, .done, .failed: return false
    }
  }

  var body: some View {
    switch control {
    case .action(_, let label, let icon, let primary, _):
      let button = Button { model.submit(.press(control)) } label: {
        HStack(spacing: 4) {
          CatalogGlyph(key: icon, side: 14)
          Text(label).font(.footnote).lineLimit(2)
        }
        .frame(maxWidth: .infinity)
      }
      .disabled(busy)
      if primary { button.buttonStyle(.borderedProminent) } else { button.buttonStyle(.bordered) }
    case .toggle(_, let label, let on):
      if control.offersBothDirections {
        // State not reported: both directions, neither highlighted (an unknown state is never drawn as off).
        VStack(alignment: .leading, spacing: 4) {
          Text(label).font(.footnote).lineLimit(2)
          HStack(spacing: 4) {
            directionButton(label, on: false)
            directionButton(label, on: true)
          }
        }
      } else {
        Toggle(label, isOn: Binding(get: { on ?? false }, set: { model.submit(.toggle(control, on: $0)) })).disabled(busy)
      }
    case .slider(_, let label, let value, let min, let max, let step, let unit):
      if control.opensEditor {
        NavigationLink {
          ValueEditor(model: model, control: control, start: control.editorStart, range: min...max, step: step, unit: unit)
        } label: {
          valueLabel(label, WatchControlMath.format(value, unit: unit))
        }
        .disabled(busy)
      } else {
        valueLabel(label, WatchControlMath.format(nil))
      }
    case .number(_, let label, let value, let step, let unit):
      if control.opensEditor {
        NavigationLink {
          ValueEditor(model: model, control: control, start: control.editorStart, range: nil, step: step ?? 1, unit: unit)
        } label: {
          valueLabel(label, WatchControlMath.format(value, unit: unit))
        }
        .disabled(busy)
      } else {
        valueLabel(label, WatchControlMath.format(nil))
      }
    case .picker(_, let label, let current, let options):
      Picker(
        label, selection: Binding(get: { current ?? "" }, set: { model.submit(.choice(control, $0)) })
      ) {
        ForEach(options, id: \.value) { Text($0.label).tag($0.value) }
      }
      .pickerStyle(.navigationLink)
      .disabled(busy)
    case .text(_, let label, let value):
      TextEntry(model: model, control: control, label: label, start: value ?? "").disabled(busy)
    }
  }

  /// One side of an unreported toggle: the same localized word the widgets use, spoken with the control's name.
  private func directionButton(_ label: String, on: Bool) -> some View {
    let word = NativeText.text(on ? "widget.state.on" : "widget.state.off", [:], preferredLanguages: Locale.preferredLanguages)
    return Button { model.submit(.toggle(control, on: on)) } label: {
      Text(word).font(.footnote).frame(maxWidth: .infinity)
    }
    .buttonStyle(.bordered)
    .disabled(busy)
    .accessibilityLabel("\(label), \(word)")
  }

  private func valueLabel(_ label: String, _ shown: String) -> some View {
    HStack {
      Text(label).font(.footnote).lineLimit(2)
      Spacer(minLength: 2)
      Text(shown).font(.footnote).foregroundStyle(WatchPalette.muted)
    }
  }
}

/// A slider or a number: a Stepper (the Digital Crown turns it) and a Set button that sends the value once. A slider's
/// range clamps the Stepper and the value is snapped to the control's step before it is sent.
private struct ValueEditor: View {
  @ObservedObject var model: WatchDetailModel
  let control: WatchDetailControl
  let range: ClosedRange<Double>?
  let step: Double
  let unit: String
  /// Nil until the person picks one: a value the hub did not report is never made up.
  @State private var value: Double?
  @Environment(\.dismiss) private var dismiss

  init(
    model: WatchDetailModel, control: WatchDetailControl, start: Double?, range: ClosedRange<Double>?, step: Double, unit: String
  ) {
    self.model = model
    self.control = control
    self.range = range
    self.step = step
    self.unit = unit
    _value = State(initialValue: start)
  }

  var body: some View {
    VStack(spacing: 8) {
      Text(control.label).font(.footnote).foregroundStyle(WatchPalette.muted).lineLimit(2)
      Text(WatchControlMath.format(value, unit: unit)).font(.title3.weight(.semibold))
      stepper
      Button(WatchDetailText.text(.set)) {
        if let value { model.submit(.number(control, value)) }
        dismiss()
      }
      .buttonStyle(.borderedProminent)
      .disabled(value == nil)
    }
    .navigationTitle(control.label)
  }

  @ViewBuilder private var stepper: some View {
    if let current = value {
      let bound = Binding(get: { current }, set: { value = $0 })
      if let range {
        Stepper("", value: bound, in: range, step: step).labelsHidden()
      } else {
        Stepper("", value: bound, step: step).labelsHidden()
      }
    } else if let range {
      // Nothing chosen yet: the first "+" picks the minimum and the first "-" the maximum, then it steps as usual.
      Stepper(
        "",
        onIncrement: { value = WatchControlMath.firstValue(increase: true, min: range.lowerBound, max: range.upperBound, step: step) },
        onDecrement: { value = WatchControlMath.firstValue(increase: false, min: range.lowerBound, max: range.upperBound, step: step) }
      ).labelsHidden()
    }
  }
}

private struct TextEntry: View {
  @ObservedObject var model: WatchDetailModel
  let control: WatchDetailControl
  let label: String
  @State private var draft: String

  init(model: WatchDetailModel, control: WatchDetailControl, label: String, start: String) {
    self.model = model
    self.control = control
    self.label = label
    _draft = State(initialValue: start)
  }

  var body: some View {
    TextField(label, text: $draft).onSubmit { model.submit(.choice(control, draft)) }
  }
}

/// The question of a control the hub asks about (or the phone's lock holds back), in the lists' own words. Cancel is the
/// primary hand gesture; nothing is sent unless the control's own button is tapped.
private struct ControlConfirmSheet: View {
  @ObservedObject var model: WatchDetailModel
  let command: WatchControlCommand

  var body: some View {
    let device = model.heroTile.map { WatchFavouritesModel.shared.displayName($0) } ?? ""
    ScrollView {
      VStack(spacing: 6) {
        Text(WatchRowText.text(.confirmQuestion(action: command.label, device: device))).font(.headline)
          .multilineTextAlignment(.center)
        Text(WatchRowText.text(.consequence(confirm: command.confirm))).font(.footnote).foregroundStyle(WatchPalette.muted)
          .multilineTextAlignment(.center)
        Button(action: model.confirm) { Text(command.label).frame(maxWidth: .infinity) }.tint(WatchPalette.danger)
        Button(action: model.cancel) { Text(WatchRowText.text(.cancel)).frame(maxWidth: .infinity) }
          .cancelOnDoubleTap()
      }
    }
  }
}
