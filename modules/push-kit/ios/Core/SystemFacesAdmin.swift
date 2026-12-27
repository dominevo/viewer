import Foundation

// The faces only an administrator gets: the system summary, the cluster and the recordings (planning#1667).

extension SystemFaces {
  // MARK: Summary

  /// Beside the title: that the answer is old, how many parts are not known, how much was not read; with none of them, the time.
  private func summaryNote(_ answer: SystemSummary, _ context: SystemContext, fallback: String?) -> String? {
    let parts = SystemPartKind.allCases.map(answer.part)
    let unknown = parts.filter { $0.state == .unknown }.count
    let missing = parts.filter { $0.state != .unknown }.compactMap(\.unread).reduce(0, +)
    return joined([context.old, unknown > 0 ? words.counted("unknown", unknown) : nil, unread(missing)]) ?? fallback
  }

  /// An alarm keeps its ink with no figure to paint; nothing wrong is green only when everything was read.
  func figure(_ part: SystemPart, _ kind: SystemPartKind) -> SystemRun {
    let value = kind == .storage ? part.usedPercent.map { words.percent($0) } : part.count.map(String.init)
    guard part.state != .unknown, let value else {
      return SystemRun(SystemWords.dash, part.state == .attention ? .role(kind.role) : .muted, strong: true)
    }
    if part.state == .attention { return SystemRun(value, .role(kind.role), strong: true) }
    return SystemRun(value, (part.unread ?? 0) > 0 ? .muted : .role(.success), strong: true)
  }

  /// "Recordings low" (little space left): the first storage that asks for something, with its level or its word.
  func storageAlarm(_ part: SystemPart) -> String? {
    guard part.state == .attention, let worst = part.worst.first else { return nil }
    return [worst.name, worst.level.map(words.level) ?? words.storageWord(worst.word)].compactMap { $0 }.joined(separator: " ")
  }

  /// The space left, with the name of the storage it belongs to when the list of the worst holds it. While another storage raises
  /// the alarm that one is named instead: the space left would read as its own.
  func storageLeft(_ part: SystemPart) -> String? {
    guard let free = part.freeBytes else { return storageAlarm(part) }
    if let used = part.usedPercent, part.storageClass != nil,
      let owner = part.worst.first(where: { $0.level.map { $0.unit == "%" && $0.value.rounded() == used.rounded() } ?? false }) {
      return words.text("leftIn", ["name": owner.name, "size": words.bytes(free)])
    }
    return storageAlarm(part) ?? words.text("leftLine", ["size": words.bytes(free)])
  }

  /// "Cellar door 4%, Window sensor 9%", "Garden plug for 3 d", "Hub 0.1.230".
  private func detail(_ part: SystemPart, _ kind: SystemPartKind, checkedAt: Date) -> String {
    let missing = unread(part.unread)
    if part.state == .unknown { return joined([words.text("notReadShort"), missing]) ?? "" }
    if kind == .storage {
      return joined([storageLeft(part), missing]) ?? words.text("notReadShort")
    }
    if part.worst.isEmpty { return joined([part.state == .fine && missing == nil ? words.text("allWell") : nil, missing]) ?? "" }
    let named = part.worst.map { worst -> String in
      let name = worst.item?.name ?? worst.name
      switch kind {
      case .offline, .nodesDown:
        return worst.since.map { "\(name) \(words.text("for", ["time": words.duration(from: $0, to: checkedAt)]))" } ?? name
      case .updates: return [name, worst.version, worst.word == .failed ? words.word(.failed) : nil].compactMap { $0 }.joined(separator: " ")
      default: return [name, worst.level.map(words.level) ?? words.word(worst.word)].compactMap { $0 }.joined(separator: " ")
      }
    }
    return joined([named.joined(separator: ", "), missing]) ?? ""
  }

  func summary(_ answer: SystemSummary, _ context: SystemContext) -> SystemFace {
    let tiles = SystemPartKind.allCases.map { kind -> SystemTile in
      let part = answer.part(kind)
      return SystemTile(
        icon: kind.icon, value: figure(part, kind), label: words.text(kind.rawValue),
        detail: detail(part, kind, checkedAt: context.checkedAt))
    }
    let time = context.isLarge ? words.checked(context.checkedAt, now: now) : words.clock(context.checkedAt, now: now).text
    let note = summaryNote(answer, context, fallback: context.isSmall ? nil : time)
    if context.isSmall {
      return SystemFace(
        header: header(.summary), body: .tiles(tiles, columns: 2, labels: false), footer: footer(note, nil), old: context.old != nil)
    }
    return SystemFace(
      header: header(.summary, note: note), body: context.isLarge ? .details(tiles) : .tiles(tiles, columns: 3, labels: true), footer: nil,
      old: context.old != nil)
  }

  // MARK: Cluster

  /// All on is said only of a list that is complete.
  func nodesInk(_ nodes: SystemNodes) -> DrawInk {
    nodes.online < nodes.total ? .role(.danger) : nodes.complete ? .role(.success) : .muted
  }

  func downFor(_ node: SystemNode, _ checkedAt: Date) -> String {
    node.downSince.map { words.text("offFor", ["time": words.duration(from: $0, to: checkedAt)]) } ?? words.text("off")
  }

  private func load(_ key: String, _ percent: Double?, _ state: SystemState) -> SystemNodeLine.Load {
    SystemNodeLine.Load(label: words.text(key), bar: bar(percent, state.ink), value: words.percent(percent))
  }

  private func facts(_ answer: SystemCluster) -> [SystemFact] {
    let analysis = answer.analysis
    let missing = unread(analysis.unread)
    let analysed = analysis.camerasAnalysed.map { count in
      analysis.camerasTotal.map { words.text("ofTotal", ["count": String(count), "total": String($0)]) } ?? String(count)
    }
    return [
      SystemFact(
        label: words.text("analysis"),
        value: joined([analysis.framesPerSecond.map { words.text("framesPerSecond", ["count": words.number($0)]) } ?? SystemWords.dash, missing]) ?? SystemWords.dash),
      SystemFact(label: words.text("analysed"), value: analysed ?? SystemWords.dash),
      SystemFact(
        label: words.text("hottest"),
        value: answer.hottest.map { "\(words.number($0.celsius))° · \($0.nodeName)" } ?? SystemWords.dash),
    ]
  }

  func cluster(_ answer: SystemCluster, _ context: SystemContext) -> SystemFace {
    let old = context.old != nil
    guard case .read(let nodes) = answer.nodes else {
      return SystemFace(
        header: header(.cluster, note: context.isSmall ? nil : context.old, total: SystemRun(SystemWords.dash, .muted, strong: true)),
        body: .sentence(words.text("notRead"), .muted), footer: context.isSmall ? footer(context.old, nil) : nil, old: old)
    }
    let partial = nodes.complete ? nil : words.text("nodesIncomplete")
    if context.isSmall {
      let figure = SystemFigure(
        value: SystemRun(String(nodes.online), nodesInk(nodes), strong: true), total: "/\(nodes.total)", caption: words.text("nodesOn"),
        detail: downSentence(nodes, context.checkedAt), bar: nil)
      return SystemFace(header: header(.cluster), body: .figure(figure), footer: footer(joined([context.old, partial]), nil), old: old)
    }
    let plan = SystemPlan.nodes(nodes.rows.count, context.size)
    let pages = pages(plan, rows: nodes.rows.count, offset: context.offset)
    let lines = slice(nodes.rows, plan, pages).map { node -> SystemNodeLine in
      guard node.online else {
        return SystemNodeLine(dot: .role(.danger), name: node.name, loads: [], down: SystemRun(downFor(node, context.checkedAt), .role(.danger), strong: true))
      }
      return SystemNodeLine(
        dot: .role(.success), name: node.name,
        loads: [load("cpu", node.cpuPercent, node.cpuState), load("memory", node.memoryPercent, node.memoryState)], down: nil)
    }
    let on = words.text("nodesOnOf", ["count": String(nodes.online), "total": String(nodes.total)])
    let checked = context.old ?? words.text("checkedLine", ["time": words.clock(context.checkedAt, now: now).text])
    return SystemFace(
      header: header(.cluster, note: joined([context.isLarge ? nil : context.old, partial, on])),
      body: .nodes(lines, plan: plan, facts: context.isLarge ? facts(answer) : []), footer: footer(context.isLarge ? checked : nil, pages),
      old: old)
  }

  /// One node off tells since when; several are named.
  private func downSentence(_ nodes: SystemNodes, _ checkedAt: Date) -> [SystemRun] {
    let down = nodes.rows.filter { !$0.online }
    guard let first = down.first else { return [] }
    if down.count == 1 {
      return [SystemRun(first.name, .role(.danger), strong: true), SystemRun(downFor(first, checkedAt))]
    }
    return [SystemRun(down.map(\.name).joined(separator: ", "), .role(.danger), strong: true), SystemRun(words.text("offMany"))]
  }

  // MARK: Recordings

  func camerasInk(_ cameras: SystemCameras) -> DrawInk {
    if (cameras.stopped ?? 0) > 0 { return .role(.warning) }
    if cameras.total == 0 { return .muted }
    return cameras.stopped == 0 && cameras.unread == 0 ? .role(.success) : .muted
  }

  private func line(_ camera: SystemCamera, checkedAt: Date, roomy: Bool) -> SystemLine {
    let value: SystemRun
    let dot: DrawInk
    switch camera.state {
    case .stopped:
      dot = .role(.danger)
      let time = camera.stoppedSince.map { words.duration(from: $0, to: checkedAt) }
      value = SystemRun(time.map { words.text(roomy ? "stoppedFor" : "stoppedTime", ["time": $0]) } ?? words.text("stopped"), dot, strong: true)
    case .recording:
      dot = .role(.success)
      value = SystemRun(words.kept(camera.daysKept, long: roomy), .muted, strong: true)
    case .waiting:
      dot = .muted
      value = SystemRun(words.text("cameraWaiting"), .muted, strong: true)
    case .unread:
      dot = .subtle
      value = SystemRun(words.text("cameraUnread"), .muted, strong: true)
    }
    return SystemLine(dot: dot, name: camera.name, note: nil, value: value, link: camera.deviceId.map(SystemLink.camera))
  }

  func camerasUnread(_ cameras: SystemCameras) -> String? {
    cameras.unread.flatMap { $0 > 0 ? words.counted("camerasUnread", $0) : nil }
  }

  func recordings(_ answer: SystemRecordings, _ context: SystemContext) -> SystemFace {
    let old = context.old != nil
    let storage = answer.storage.value
    let spaceBar = storage.map { bar($0.usedPercent, storageInk($0.state, unread: $0.fullest?.unread)) }
    guard case .read(let cameras) = answer.cameras else {
      return SystemFace(
        header: header(.recordings, note: context.isSmall ? nil : context.old, total: SystemRun(SystemWords.dash, .muted, strong: true)),
        body: .sentence(words.text("notRead"), .muted), footer: context.isSmall ? footer(context.old, nil) : nil, old: old)
    }
    if context.isSmall {
      let waiting = cameras.waiting.flatMap { $0 > 0 ? words.text("camerasWaiting", ["count": String($0)]) : nil }
      let figure = SystemFigure(
        value: SystemRun(String(cameras.recording), camerasInk(cameras), strong: true), total: "/\(cameras.total)",
        caption: words.text("camerasRecord"), detail: [joined([waiting, camerasUnread(cameras)])].compactMap { $0 }.map { SystemRun($0) }, bar: spaceBar ?? bar(nil, .muted))
      return SystemFace(
        header: header(.recordings), body: .figure(figure), footer: footer(joined([context.old, space(answer.storage, "leftLine")]), nil), old: old)
    }
    let plan = SystemPlan.cameras(cameras.rows.count, context.size)
    let pages = pages(plan, rows: cameras.rows.count, offset: context.offset)
    let lines = slice(cameras.rows, plan, pages).map { line($0, checkedAt: context.checkedAt, roomy: plan.roomy) }
    let cut = cut(cameras.rows.count, of: cameras.total)
    let on = words.text("camerasRecordOf", ["count": String(cameras.recording), "total": String(cameras.total)])
    let few = cameras.rows.count <= 10
    let storages = context.isLarge && few ? (storage?.classes ?? []).map(storageLine) : []
    let pace = storage?.estimatedDays.map { words.text("pace", ["count": words.number($0)]) }
    return SystemFace(
      header: header(.recordings, note: joined([context.old, camerasUnread(cameras), on])),
      body: .cameras(SystemLines(lines: lines, plan: plan), bar: !context.isLarge && few ? spaceBar : nil, storages: storages),
      footer: footer(joined([cut, storages.isEmpty ? space(answer.storage, "left") : pace]), pages), old: old)
  }

  /// The space left (`key`: the words for it) and how much was not read. A storage that was not read at all says so.
  func space(_ storage: SystemRead<SystemStorage>, _ key: String) -> String? {
    guard case .read(let storage) = storage else { return words.text("spaceUnread") }
    return joined([storage.freeBytes.map { words.text(key, ["size": words.bytes($0)]) }, unread(storage.unread)])
  }

  private func storageInk(_ state: SystemState, unread: Int?) -> DrawInk {
    state == .fine && (unread ?? 0) > 0 ? .muted : state.ink
  }

  private func storageLine(_ storage: SystemStorageClass) -> SystemStorageLine {
    let missing = unread(storage.unread)
    let used = storage.usedBytes == nil && missing != nil ? nil : words.used(storage.usedBytes, of: storage.totalBytes)
    return SystemStorageLine(
      name: storage.name, value: joined([used, missing]) ?? SystemWords.dash,
      bar: bar(storage.usedPercent, storageInk(storage.state, unread: storage.unread)))
  }
}
