import Foundation

// The Lock Screen and the watch (planning#1667): a line, a circle, a rectangle and the corner of a face.

extension SystemFaces {
  func accessory(_ answer: SystemAnswer, _ context: SystemContext) -> SystemFace {
    let glance = glance(answer, context)
    let clock = words.clock(context.checkedAt, now: now).text
    let old = context.old != nil
    let body: SystemBody
    switch context.size {
    case .accessoryInline: body = .inline(old ? "\(glance.line) (\(clock))" : glance.line)
    // An old figure stands under the time it was checked, where its icon would be.
    case .accessoryCircular: body = .circle(icon: old ? nil : glance.icon, value: glance.figure)
    case .accessoryCorner: body = .circle(icon: nil, value: glance.figure)
    default:
      body = .rectangle(title: SystemRun(glance.title, .foreground, strong: true), lines: lines(glance, old: context.old, clock: clock))
    }
    let title = words.text(context.view.rawValue)
    return SystemFace(
      header: SystemHeader(icon: glance.icon, ink: .foreground, title: title, note: old ? clock : nil, total: nil), body: body, footer: nil,
      old: old, aside: glance.aside)
  }

  /// Two lines: the first fact, then how old the answer is and what was not read. A current and whole answer has room for a second fact.
  private func lines(_ glance: Glance, old: String?, clock: String) -> [String] {
    // Beside what was not read, the time alone: the two do not fit with the words "data from".
    let told = glance.missing.map { joined([old == nil ? nil : clock, $0]) ?? $0 } ?? old
    guard let told else { return Array(glance.facts.prefix(2)) }
    return [glance.facts.first, told].compactMap { $0 }
  }

  /// The corner of a watch face: the figure, and along the bezel what it counts (with the time of an old answer).
  public func corner(_ reading: SystemReading, view: SystemView?) -> WidgetCorner {
    let face = face(reading, view: view, size: .accessoryCorner)
    var figure = SystemWords.dash
    if case .circle(_, let value) = face.body { figure = value.text }
    return WidgetCorner(face: .text(figure), gauge: nil, label: joined([face.header.title, face.aside, face.header.note]) ?? "", spoken: nil)
  }

  private struct Glance {
    let icon: String
    let figure: SystemRun
    let title: String
    /// The lines of the rectangle, the gravest first.
    let facts: [String]
    /// What was not read: it always has a line.
    var missing: String? = nil
    var aside: String? = nil
    let line: String
  }

  private func glance(_ answer: SystemAnswer, _ context: SystemContext) -> Glance {
    switch answer {
    case .attention(let answer):
      if context.view == .attention { return together(answer) }
      let kind = context.view.families.first ?? .batteries
      return glance(answer.family(kind), kind, context)
    case .summary(let answer): return context.view == .storage ? storage(answer) : summary(answer)
    case .cluster(let answer): return cluster(answer, context)
    case .recordings(let answer): return recordings(answer, context)
    }
  }

  private func glance(_ family: SystemRead<SystemFamily>, _ kind: SystemFamilyKind, _ context: SystemContext) -> Glance {
    let title = words.text(kind.view.rawValue)
    let total = total(family, kind)
    guard case .read(let list) = family else {
      return Glance(icon: kind.view.icon, figure: total, title: title, facts: [words.text("notReadShort")], line: "\(title): \(SystemWords.dash)")
    }
    let missing = unread(list.unread)
    let rows = list.rows.prefix(2).map { row -> String in
      let line = line(row, kind, checkedAt: context.checkedAt, roomy: false)
      return "\(line.name) \(line.value.text)"
    }
    let well = list.total == 0 && list.unread == 0
    let facts = list.total == 0 ? [well ? words.text("allWell") : words.text("noneOfRead")] : rows
    // As for the three together: with devices that were not read, nothing counted is a dash and never 0, and a count is a lower
    // bound the circle marks on the figure itself. The rectangle and the line say what was not read in words.
    let counted = list.total == 0 && missing != nil ? SystemWords.dash : total.text
    let figure = missing == nil ? total : SystemRun(list.total > 0 ? counted + Self.atLeast : counted, total.ink, strong: true)
    return Glance(
      icon: kind.view.icon, figure: figure, title: "\(title) \(counted)", facts: facts, missing: missing, aside: missing,
      line: "\(title): \([well ? words.text("allWell") : counted, missing].compactMap { $0 }.joined(separator: ", "))")
  }

  /// The mark of a count that is a lower bound; the same in every language.
  static let atLeast = "+"

  /// The three families in one figure: what was counted, and beside it what could not be. Nothing counted is 0 only when
  /// every family was read whole; otherwise it is a dash.
  private func together(_ answer: SystemAttention) -> Glance {
    let title = words.text(SystemView.attention.rawValue)
    let families = SystemFamilyKind.allCases.map { ($0, answer.family($0).value) }
    let found = families.compactMap { kind, list in list.flatMap { $0.total > 0 ? words.counted("line.\(kind.rawValue)", $0.total) : nil } }
    let sum = families.compactMap { $0.1?.total }.reduce(0, +)
    let unknown = families.filter { $0.1 == nil }.count
    let missing = families.compactMap { $0.1?.unread }.reduce(0, +)
    let blind = [unknown > 0 ? words.counted("unknown", unknown) : nil, unread(missing)].compactMap { $0 }.joined(separator: ", ")
    let told = [found.prefix(2), found.dropFirst(2)].map { $0.joined(separator: ", ") }.filter { !$0.isEmpty }
    let facts = told.isEmpty && blind.isEmpty ? [words.text("allWell")] : told
    // A sum that misses a family or some devices is a lower bound, and a circle has no room to say what is missing: the
    // figure itself says "at least". The rectangle and the line say what was not read in words, so their number stays plain.
    let counted = sum == 0 && !blind.isEmpty ? SystemWords.dash : String(sum)
    let figure = SystemRun(
      sum > 0 && !blind.isEmpty ? counted + Self.atLeast : counted, sum > 0 ? .role(.warning) : blind.isEmpty ? .role(.success) : .muted,
      strong: true)
    let said = (found.isEmpty && blind.isEmpty ? [words.text("allWell")] : found) + (blind.isEmpty ? [] : [blind])
    return Glance(
      icon: SystemView.attention.icon, figure: figure, title: "\(title) \(counted)", facts: facts, missing: blind.isEmpty ? nil : blind,
      aside: blind.isEmpty ? nil : blind, line: "\(title): \(said.joined(separator: ", "))")
  }

  /// The parts that ask for something, the gravest first.
  private static let gravity: [SystemPartKind] = [.nodesDown, .offline, .batteries, .storage, .consumables, .updates]

  private func summary(_ answer: SystemSummary) -> Glance {
    let title = words.text(SystemView.summary.rawValue)
    let found = Self.gravity.compactMap { kind -> String? in
      let part = answer.part(kind)
      guard part.state == .attention else { return nil }
      if kind == .storage {
        return part.usedPercent.map { words.text("line.storage", ["value": words.number($0)]) }
          ?? "\(words.text(kind.rawValue)): \(storageAlarm(part) ?? SystemWords.dash)"
      }
      return part.count.flatMap { $0 > 0 ? words.counted("line.\(kind.rawValue)", $0) : nil }
    }
    let parts = SystemPartKind.allCases.map(answer.part)
    let unknown = parts.filter { $0.state == .unknown }.count
    let missing = parts.filter { $0.state != .unknown }.compactMap(\.unread).reduce(0, +)
    let blind = [unknown > 0 ? words.counted("unknown", unknown) : nil, unread(missing)].compactMap { $0 }.joined(separator: ", ")
    let told = [found.prefix(2), found.dropFirst(2)].map { $0.joined(separator: ", ") }.filter { !$0.isEmpty }
    let facts = told.isEmpty && blind.isEmpty ? [words.text("allWell")] : told
    let count = found.count
    return Glance(
      icon: SystemView.summary.icon,
      figure: SystemRun(count == 0 && !blind.isEmpty ? SystemWords.dash : String(count), count > 0 ? .role(.warning) : blind.isEmpty ? .role(.success) : .muted, strong: true),
      title: title, facts: facts, missing: blind.isEmpty ? nil : blind, aside: blind.isEmpty ? nil : blind,
      line: "\(title): \(facts.first ?? blind)")
  }

  private func storage(_ answer: SystemSummary) -> Glance {
    let title = words.text(SystemView.storage.rawValue)
    let part = answer.part(.storage)
    let figure = figure(part, .storage)
    let missing = unread(part.unread)
    let alarm = part.usedPercent == nil ? storageAlarm(part) : nil
    let facts = part.state == .unknown ? [words.text("notReadShort")] : [storageLeft(part)].compactMap { $0 }
    return Glance(
      icon: SystemView.storage.icon, figure: figure, title: "\(title) \(figure.text)", facts: facts, missing: missing, aside: joined([alarm, missing]),
      line: "\(title): \([alarm ?? figure.text, missing].compactMap { $0 }.joined(separator: ", "))")
  }

  private func cluster(_ answer: SystemCluster, _ context: SystemContext) -> Glance {
    let title = words.text(SystemView.cluster.rawValue)
    guard case .read(let nodes) = answer.nodes else {
      return Glance(icon: "server", figure: SystemRun(SystemWords.dash, .muted, strong: true), title: title, facts: [words.text("notReadShort")], line: "\(title): \(SystemWords.dash)")
    }
    let figure = "\(nodes.online)/\(nodes.total)"
    // Of a node that is on and has no row that can be read, the load is not known.
    let silent = nodes.online - nodes.rows.filter(\.online).count
    let partial = nodes.complete && silent <= 0 ? nil : words.text("nodesIncomplete")
    var facts = downFacts(nodes, context.checkedAt, alone: partial == nil)
    if facts.isEmpty { facts = [nodes.rows.compactMap(overload).joined(separator: ", ")].filter { !$0.isEmpty } }
    if facts.isEmpty, partial == nil { facts = [words.text("allWell")] }
    let line = nodes.online < nodes.total ? words.counted("line.nodesDown", nodes.total - nodes.online) : nil
    return Glance(
      icon: context.size == .accessoryRectangular ? SystemView.cluster.icon : "server", figure: SystemRun(figure, nodesInk(nodes), strong: true), title: "\(title) \(figure)", facts: facts, missing: partial, aside: partial,
      line: "\(title) \(figure)" + (line.map { ": \($0)" } ?? ""))
  }

  /// The nodes that are off. `alone`: nothing else has to be said, so one node has both lines, its name and since when.
  private func downFacts(_ nodes: SystemNodes, _ checkedAt: Date, alone: Bool) -> [String] {
    let off = nodes.total - nodes.online
    let down = nodes.rows.filter { !$0.online }
    guard off > 0 || !down.isEmpty else { return [] }
    let counted = words.counted("line.nodesDown", max(off, down.count))
    guard let first = down.first else { return [counted] }
    let names = down.map(\.name).joined(separator: ", ")
    if down.count > 1 || off > 1 { return alone ? [names, counted] : ["\(names): \(counted)"] }
    if !alone { return ["\(first.name) \(downFor(first, checkedAt))"] }
    return ["\(first.name) \(words.text("off"))"] + [first.downSince.map { words.text("for", ["time": words.duration(from: $0, to: checkedAt)]) }].compactMap { $0 }
  }

  /// "Hub RAM 88%": a node that is on and works too hard.
  private func overload(_ node: SystemNode) -> String? {
    guard node.online else { return nil }
    let loads = [("cpu", node.cpuState, node.cpuPercent), ("memory", node.memoryState, node.memoryPercent)].filter { $0.1 == .attention }
    guard !loads.isEmpty else { return nil }
    return ([node.name] + loads.map { "\(words.text($0.0)) \(words.percent($0.2))" }).joined(separator: " ")
  }

  private func recordings(_ answer: SystemRecordings, _ context: SystemContext) -> Glance {
    let title = words.text(SystemView.recordings.rawValue)
    let icon = SystemView.recordings.icon
    guard case .read(let cameras) = answer.cameras else {
      return Glance(icon: icon, figure: SystemRun(SystemWords.dash, .muted, strong: true), title: title, facts: [words.text("notReadShort")], line: "\(title): \(SystemWords.dash)")
    }
    let on = words.text("camerasRecordOf", ["count": String(cameras.recording), "total": String(cameras.total)])
    let stopped = cameras.rows.filter { $0.state == .stopped }
    let first = stopped.first.map { camera -> String in
      if stopped.count > 1 { return "\(words.text("stopped")): \(stopped.map(\.name).joined(separator: ", "))" }
      let time = camera.stoppedSince.map { words.text("stoppedFor", ["time": words.duration(from: $0, to: context.checkedAt)]) } ?? words.text("stopped")
      return "\(camera.name) \(time)"
    }
    let missing = camerasUnread(cameras)
    return Glance(
      icon: icon, figure: SystemRun("\(cameras.recording)/\(cameras.total)", camerasInk(cameras), strong: true), title: on,
      facts: [first, space(answer.storage, "leftLine")].compactMap { $0 }, missing: missing, aside: missing, line: joined([on, missing]) ?? on)
  }
}
