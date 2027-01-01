import Foundation

// From an answer to a face (planning#1667). The rules of truth live here: a number that is not known is a dash and grey, never 0;
// something not read is told beside the total and is never "all well"; a waiting camera is no fault; colours follow the hub's
// states; an old answer keeps its numbers and says when they were checked; no answer for a person who may not see it shows none.

extension SystemView {
  var icon: String {
    switch self {
    case .batteries: return "battery-low"
    case .consumables: return "droplet"
    case .offline: return "wifi-off"
    case .attention: return "wrench"
    case .summary: return "activity"
    case .cluster: return "network"
    case .recordings: return "cctv"
    case .storage: return "hard-drive"
    }
  }
}

extension SystemFamilyKind {
  var view: SystemView {
    switch self {
    case .batteries: return .batteries
    case .consumables: return .consumables
    case .offline: return .offline
    }
  }

  var role: PaletteRole { self == .offline ? .danger : .warning }
}

extension SystemPartKind {
  var icon: String {
    switch self {
    case .batteries: return "battery-low"
    case .consumables: return "droplet"
    case .offline: return "wifi-off"
    case .nodesDown: return "server-off"
    case .updates: return "download"
    case .storage: return "hard-drive"
    }
  }

  var role: PaletteRole {
    switch self {
    case .batteries, .consumables, .storage: return .warning
    case .offline, .nodesDown: return .danger
    case .updates: return .info
    }
  }
}

extension SystemState {
  /// The ink of a load or a storage in this state.
  var ink: DrawInk {
    switch self {
    case .fine: return .role(.success)
    case .attention: return .role(.warning)
    case .unknown: return .muted
    }
  }
}

public struct SystemFaces: Sendable {
  let words: SystemWords
  let now: Date

  public init(words: SystemWords = SystemWords(), now: Date) {
    self.words = words
    self.now = now
  }

  /// `offset`: how many times the arrow was tapped. `view` nil: a widget a newer app made.
  public func face(_ reading: SystemReading, view: SystemView?, size: WidgetSizeClass, offset: Int = 0) -> SystemFace {
    guard let view else { return problem(.oldApp, view: .summary, size: size) }
    switch reading {
    case .problem(let why): return problem(why, view: view, size: size)
    case .answer(let answer):
      let old = now >= answer.freshUntil ? words.old(answer.checkedAt, now: now) : nil
      let context = SystemContext(view: view, size: size, offset: offset, checkedAt: answer.checkedAt, old: old)
      if size.isAccessory { return accessory(answer, context) }
      switch (answer, view) {
      case (.attention(let answer), .attention): return context.isLarge ? everything(answer, context) : counts(answer, context)
      case (.attention(let answer), _): return view.families.first.map { devices(answer.family($0), $0, context) } ?? problem(.noAnswer, view: view, size: size)
      case (.summary(let answer), _): return summary(answer, context)
      case (.cluster(let answer), _): return cluster(answer, context)
      case (.recordings(let answer), _): return recordings(answer, context)
      }
    }
  }

  // MARK: No numbers

  func problem(_ why: SystemProblem, view: SystemView, size: WidgetSizeClass) -> SystemFace {
    let sentence = words.text("problem.\(why.rawValue)")
    let title = words.text(view.rawValue)
    let body: SystemBody
    switch size {
    case .accessoryCircular, .accessoryCorner: body = .circle(icon: view.icon, value: SystemRun(SystemWords.dash))
    case .accessoryRectangular: body = .rectangle(title: SystemRun(title, .foreground, strong: true), lines: [sentence])
    case .accessoryInline: body = .inline("\(title): \(SystemWords.dash)")
    default: body = .sentence(sentence, .muted)
    }
    return SystemFace(header: header(view, ink: .muted), body: body, footer: nil, old: false)
  }

  // MARK: Pieces

  func header(_ view: SystemView, ink: DrawInk = .muted, note: String? = nil, total: SystemRun? = nil) -> SystemHeader {
    SystemHeader(icon: view.icon, ink: ink, title: words.text(view.rawValue), note: note, total: total)
  }

  func joined(_ parts: [String?]) -> String? {
    let said = parts.compactMap { $0 }.filter { !$0.isEmpty }
    return said.isEmpty ? nil : said.joined(separator: " · ")
  }

  func pages(_ plan: SystemPlan, rows: Int, offset: Int) -> SystemPages? { pages(plan.pages(rows), offset: offset) }

  func pages(_ count: Int, offset: Int) -> SystemPages? {
    guard count > 1 else { return nil }
    let page = SystemPaging.page(offset, of: count)
    return SystemPages(
      page: page, count: count, label: words.text("page", ["page": String(page + 1), "count": String(count)]),
      spoken: words.text("nextPage"))
  }

  func slice<Row>(_ rows: [Row], _ plan: SystemPlan, _ pages: SystemPages?) -> [Row] {
    Array(rows.dropFirst((pages?.page ?? 0) * plan.perPage).prefix(plan.perPage))
  }

  func footer(_ note: String?, _ pages: SystemPages?) -> SystemFooter? {
    note == nil && pages == nil ? nil : SystemFooter(note: note, pages: pages)
  }

  /// The rows the hub's limit cut off: more than any page of this widget can reach.
  func cut(_ shown: Int, of total: Int) -> String? {
    shown < total ? words.text("first", ["shown": String(shown), "total": String(total)]) : nil
  }

  func bar(_ percent: Double?, _ ink: DrawInk) -> SystemBar {
    SystemBar(fraction: percent.map { min(max($0 / 100, 0), 1) }, ink: percent == nil ? .muted : ink)
  }

  // MARK: Batteries, consumables, offline devices

  func unread(_ count: Int?) -> String? { count.flatMap { $0 > 0 ? words.counted("unread", $0) : nil } }

  /// 0 is all well only when everything was read.
  func total(_ family: SystemRead<SystemFamily>, _ kind: SystemFamilyKind) -> SystemRun {
    guard case .read(let list) = family else { return SystemRun(SystemWords.dash, .muted, strong: true) }
    if list.total > 0 { return SystemRun(String(list.total), .role(kind.role), strong: true) }
    return SystemRun("0", list.unread == 0 ? .role(.success) : .muted, strong: true)
  }

  func line(_ row: SystemAttentionRow, _ kind: SystemFamilyKind, checkedAt: Date, roomy: Bool) -> SystemLine {
    let value: String
    if kind == .offline {
      value = row.since.map { words.duration(from: $0, to: checkedAt) } ?? SystemWords.dash
    } else {
      value = row.level.map(words.level) ?? words.word(row.word) ?? SystemWords.dash
    }
    let ink: DrawInk = value == SystemWords.dash ? .muted : .role(row.word == .critical ? .danger : kind.role)
    return SystemLine(
      dot: nil, name: row.item?.name ?? row.name, note: roomy ? row.place ?? (row.item == nil ? nil : row.name) : nil,
      value: SystemRun(value, ink, strong: true), link: row.deviceId.map(SystemLink.device))
  }

  private func devices(_ family: SystemRead<SystemFamily>, _ kind: SystemFamilyKind, _ context: SystemContext) -> SystemFace {
    let small = context.isSmall
    let large = context.isLarge
    guard case .read(let list) = family else {
      let header = header(kind.view, note: small ? nil : context.old, total: total(family, kind))
      return SystemFace(
        header: header, body: .sentence(words.text("notRead"), .muted), footer: small ? footer(context.old, nil) : nil, old: context.old != nil)
    }
    let missing = unread(list.unread)
    let cut = cut(list.rows.count, of: list.total)
    let told = small && (context.old != nil || missing != nil || cut != nil)
    let plan = SystemPlan.devices(list.rows.count, context.size, told: told)
    let pages = pages(plan, rows: list.rows.count, offset: context.offset)
    let shown = slice(list.rows, plan, pages).map { line($0, kind, checkedAt: context.checkedAt, roomy: plan.roomy) }
    // The medium widget tells beside its total, the small one under its rows, the large one has a line of its own for all of it.
    let headerNote = small ? nil : large ? missing : joined([context.old, missing])
    var note: String?
    if small { note = joined([context.old, missing, cut]) }
    if large {
      note = joined([
        list.threshold.map { words.text("threshold", ["value": words.number($0)]) }, cut,
        context.old ?? words.checked(context.checkedAt, now: now),
      ])
    }
    if !small, !large { note = cut }
    let body: SystemBody =
      list.total == 0
      ? (list.unread == 0 ? .sentence(words.text("allWell"), .role(.success)) : .sentence(words.text("noneOfRead"), .muted))
      : .lines(SystemLines(lines: shown, plan: plan))
    return SystemFace(
      header: header(kind.view, ink: headerInk(list, kind), note: headerNote, total: total(family, kind)), body: body,
      footer: footer(note, pages), old: context.old != nil)
  }

  /// The three families where their rows do not fit: a count each, and in the medium widget the worst of each by name. A family
  /// that was not read is a dash, and what it could not read is told beside the ones it names.
  private func counts(_ answer: SystemAttention, _ context: SystemContext) -> SystemFace {
    let tiles = SystemFamilyKind.allCases.map { kind -> SystemTile in
      let family = answer.family(kind)
      let detail: String
      if let list = family.value {
        let named = list.rows.prefix(2).map { row -> String in
          let line = line(row, kind, checkedAt: context.checkedAt, roomy: false)
          return "\(line.name) \(line.value.text)"
        }
        let well = list.total == 0 && list.unread == 0 ? words.text("allWell") : nil
        // What was not read stands first: the names are what a narrow line may cut.
        detail = joined([unread(list.unread), named.isEmpty ? well : named.joined(separator: ", ")]) ?? ""
      } else {
        detail = words.text("notReadShort")
      }
      return SystemTile(icon: kind.view.icon, value: total(family, kind), label: words.text(kind.view.rawValue), detail: detail)
    }
    let time = context.old ?? words.clock(context.checkedAt, now: now).text
    if context.isSmall {
      return SystemFace(
        header: header(.attention), body: .tiles(tiles, columns: 1, labels: true), footer: footer(context.old, nil), old: context.old != nil)
    }
    return SystemFace(header: header(.attention, note: time), body: .details(tiles), footer: nil, old: context.old != nil)
  }

  private func headerInk(_ list: SystemFamily, _ kind: SystemFamilyKind) -> DrawInk {
    list.total > 0 ? .role(kind.role) : list.unread == 0 ? .role(.success) : .muted
  }

  // MARK: Everything together

  private func everything(_ answer: SystemAttention, _ context: SystemContext) -> SystemFace {
    let kinds = SystemFamilyKind.allCases
    let families = kinds.map(answer.family)
    let cuts = SystemSections.pages(families.map { $0.value?.rows.count ?? 0 })
    let pages = pages(cuts.count, offset: context.offset)
    let sections = cuts[pages?.page ?? 0].map { slice -> SystemSection in
      let kind = kinds[slice.family]
      let family = families[slice.family]
      let list = family.value
      let ink = list.map { headerInk($0, kind) } ?? .muted
      let note = list == nil ? words.text("notReadShort") : joined([unread(list?.unread), list.flatMap { cut($0.rows.count, of: $0.total) }])
      return SystemSection(
        header: header(kind.view, ink: ink, note: note, total: total(family, kind)),
        lines: (list?.rows[slice.rows] ?? []).map { line($0, kind, checkedAt: context.checkedAt, roomy: false) })
    }
    return SystemFace(
      header: header(.attention, note: context.old ?? words.clock(context.checkedAt, now: now).text), body: .sections(sections),
      footer: footer(nil, pages), old: context.old != nil)
  }
}

/// What every face is made for.
struct SystemContext {
  let view: SystemView
  let size: WidgetSizeClass
  let offset: Int
  let checkedAt: Date
  /// "data from 21:14" once the answer is no longer current.
  let old: String?

  var isLarge: Bool { size == .large || size == .l }
  var isSmall: Bool { size == .small || size == .s }
}
