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
      let lines = context.old.map { [glance.lines.first, $0].compactMap { $0 } } ?? glance.lines
      body = .rectangle(title: SystemRun(glance.title, .foreground, strong: true), lines: Array(lines.prefix(2)))
    }
    let title = words.text(context.view.rawValue)
    return SystemFace(
      header: SystemHeader(icon: glance.icon, ink: .foreground, title: title, note: old ? clock : nil, total: nil), body: body, footer: nil,
      old: old)
  }

  /// The corner of a watch face: the figure, and along the bezel what it counts (with the time of an old answer).
  public func corner(_ reading: SystemReading, view: SystemView?) -> WidgetCorner {
    let face = face(reading, view: view, size: .accessoryCorner)
    var figure = SystemWords.dash
    if case .circle(_, let value) = face.body { figure = value.text }
    return WidgetCorner(face: .text(figure), gauge: nil, label: joined([face.header.title, face.header.note]) ?? "", spoken: nil)
  }

  private struct Glance {
    let icon: String
    let figure: SystemRun
    let title: String
    let lines: [String]
    let line: String
  }

  private func glance(_ answer: SystemAnswer, _ context: SystemContext) -> Glance {
    switch answer {
    case .attention(let answer):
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
      return Glance(icon: kind.view.icon, figure: total, title: title, lines: [words.text("notReadShort")], line: "\(title): \(SystemWords.dash)")
    }
    let missing = unread(list.unread)
    let rows = list.rows.prefix(missing == nil ? 2 : 1).map { row -> String in
      let line = line(row, kind, checkedAt: context.checkedAt, roomy: false)
      return "\(line.name) \(line.value.text)"
    }
    let well = list.total == 0 && list.unread == 0
    let lines = list.total == 0 ? [well ? words.text("allWell") : words.text("noneOfRead")] : rows
    return Glance(
      icon: kind.view.icon, figure: total, title: "\(title) \(total.text)", lines: lines + [missing].compactMap { $0 },
      line: "\(title): \([well ? words.text("allWell") : total.text, missing].compactMap { $0 }.joined(separator: ", "))")
  }

  /// The parts that ask for something, the gravest first.
  private static let gravity: [SystemPartKind] = [.nodesDown, .offline, .batteries, .storage, .consumables, .updates]

  private func summary(_ answer: SystemSummary) -> Glance {
    let title = words.text(SystemView.summary.rawValue)
    let found = Self.gravity.compactMap { kind -> String? in
      let part = answer.part(kind)
      guard part.state == .attention else { return nil }
      if kind == .storage { return part.usedPercent.map { words.text("line.storage", ["value": words.number($0)]) } }
      return part.count.flatMap { $0 > 0 ? words.counted("line.\(kind.rawValue)", $0) : nil }
    }
    let parts = SystemPartKind.allCases.map(answer.part)
    let unknown = parts.filter { $0.state == .unknown }.count
    let missing = parts.filter { $0.state != .unknown }.compactMap(\.unread).reduce(0, +)
    let blind = [unknown > 0 ? words.counted("unknown", unknown) : nil, unread(missing)].compactMap { $0 }
    let lines = [found.prefix(2).joined(separator: ", ")].filter { !$0.isEmpty } + (blind.isEmpty ? [found.dropFirst(2).joined(separator: ", ")].filter { !$0.isEmpty } : [blind.joined(separator: ", ")])
    let said = lines.isEmpty ? [words.text("allWell")] : lines
    let count = found.count
    return Glance(
      icon: SystemView.summary.icon,
      figure: SystemRun(count == 0 && !blind.isEmpty ? SystemWords.dash : String(count), count > 0 ? .role(.warning) : blind.isEmpty ? .role(.success) : .muted, strong: true),
      title: title, lines: said, line: "\(title): \(said[0])")
  }

  private func storage(_ answer: SystemSummary) -> Glance {
    let title = words.text(SystemView.storage.rawValue)
    let part = answer.part(.storage)
    let known = part.state != .unknown && part.usedPercent != nil
    let figure = SystemRun(known ? words.percent(part.usedPercent) : SystemWords.dash, known ? part.state.ink : .muted, strong: true)
    let left = part.freeBytes.map { words.text("leftLine", ["size": words.bytes($0)]) }
    return Glance(
      icon: SystemView.storage.icon, figure: figure, title: "\(title) \(figure.text)", lines: [left].compactMap { $0 }, line: "\(title): \(figure.text)")
  }

  private func cluster(_ answer: SystemCluster, _ context: SystemContext) -> Glance {
    let title = words.text(SystemView.cluster.rawValue)
    guard case .read(let nodes) = answer.nodes else {
      return Glance(icon: "server", figure: SystemRun(SystemWords.dash, .muted, strong: true), title: title, lines: [words.text("notReadShort")], line: "\(title): \(SystemWords.dash)")
    }
    let figure = "\(nodes.online)/\(nodes.total)"
    let down = nodes.rows.filter { !$0.online }
    let partial = nodes.complete ? nil : words.text("nodesIncomplete")
    var lines: [String] = []
    if down.count == 1, let node = down.first {
      lines = ["\(node.name) \(words.text("off"))", node.downSince.map { words.text("for", ["time": words.duration(from: $0, to: context.checkedAt)]) } ?? ""]
    } else if !down.isEmpty {
      lines = [down.map(\.name).joined(separator: ", "), words.counted("line.nodesDown", down.count)]
    }
    lines = lines.filter { !$0.isEmpty }
    if lines.isEmpty { lines = [partial ?? words.text("allWell")] }
    let line = nodes.online < nodes.total ? words.counted("line.nodesDown", nodes.total - nodes.online) : nil
    return Glance(
      icon: context.size == .accessoryRectangular ? SystemView.cluster.icon : "server", figure: SystemRun(figure, nodesInk(nodes), strong: true), title: "\(title) \(figure)", lines: lines,
      line: "\(title) \(figure)" + (line.map { ": \($0)" } ?? ""))
  }

  private func recordings(_ answer: SystemRecordings, _ context: SystemContext) -> Glance {
    let title = words.text(SystemView.recordings.rawValue)
    let icon = SystemView.recordings.icon
    guard case .read(let cameras) = answer.cameras else {
      return Glance(icon: icon, figure: SystemRun(SystemWords.dash, .muted, strong: true), title: title, lines: [words.text("notReadShort")], line: "\(title): \(SystemWords.dash)")
    }
    let on = words.text("camerasRecordOf", ["count": String(cameras.recording), "total": String(cameras.total)])
    let stopped = cameras.rows.filter { $0.state == .stopped }
    let first = stopped.first.map { camera -> String in
      if stopped.count > 1 { return "\(words.text("stopped")): \(stopped.map(\.name).joined(separator: ", "))" }
      let time = camera.stoppedSince.map { words.text("stoppedFor", ["time": words.duration(from: $0, to: context.checkedAt)]) } ?? words.text("stopped")
      return "\(camera.name) \(time)"
    }
    let left = answer.storage.value?.freeBytes.map { words.text("leftLine", ["size": words.bytes($0)]) }
    return Glance(
      icon: icon, figure: SystemRun("\(cameras.recording)/\(cameras.total)", camerasInk(cameras), strong: true), title: on,
      lines: [first, camerasUnread(cameras), left].compactMap { $0 }, line: joined([on, camerasUnread(cameras)]) ?? on)
  }
}
