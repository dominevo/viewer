import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// What a Devices widget draws (planning#1417): for each picked device its tile (`getTiles`), its design (`getDeviceDesigns`) and
// the reads that design asks for (`readValues`). A design carries no state; the tile and the values are the state.

public enum LevelDevicesRead {
  /// Whole milliseconds since `start`, for the timing lines.
  static func milliseconds(since start: Date) -> Int { Int(Date().timeIntervalSince(start) * 1000) }

  /// The tile a pick draws (planning#1507): the one that stands in for it (`choiceFrom` is the pick: a container answers its
  /// primary child's tile, the ref is the child's), else the pick's own, which stands in for nothing.
  static func tile(for pick: Int, in tiles: [WatchTile]) -> WatchTile? {
    tiles.first { $0.choiceFrom == pick } ?? tiles.first { $0.choiceFrom == nil && $0.ref == .device(pick) }
  }

  /// The child a pick's tile stands in for, or nil when it is the pick's own.
  static func standIn(of pick: Int, _ tile: WatchTile) -> Int? {
    guard tile.choiceFrom == pick, case .device(let child) = tile.ref, child != pick else { return nil }
    return child
  }

  /// The devices in pick order. A device with no tile (the hub did not answer for it) or no design (gone, or not visible to the
  /// caller) is not drawn; the counts are logged, never an id or a name.
  ///
  /// The tiles and the designs depend only on the picked ids, so they are read together; the values depend on the designs and
  /// are asked in ONE read for every drawn device. The line "devices widget read" says where the time went (milliseconds and
  /// counts only).
  ///
  /// A picked container is drawn as its primary child (planning#1507), and its design follows the container's choice
  /// (planning#1420), which only the tile can tell. `designs` takes the picks and, nil, "what you remember" (the call made in
  /// parallel with the tiles) or the exact stand-in per pick. Once the tiles are in, only the picks whose stand-in differs from
  /// what the design was read for are asked again; none differing, no second call.
  public static func read(
    picks: [String], signedInSlot: String?, tiles tileSource: WidgetTilesSource, values valueSource: WidgetValueSource,
    designs: @escaping ([Int], [Int: Int]?) async -> [Int: LevelDesign], log: PushKitLog?
  ) async -> [LevelDevice] {
    await round(
      picks: picks, ownValues: [:], signedInSlot: signedInSlot, tiles: tileSource, values: valueSource,
      designs: { ids, standIn, _ in await designs(ids, standIn) }, log: log
    ).map(\.device)
  }

  /// What reads the designs of a round: the picks, the stand-in per pick (nil: what the cache remembers) and the person's own
  /// value per pick.
  public typealias DesignsAsk = ([Int], [Int: Int]?, [Int: String]) async -> [Int: LevelDesign]

  /// The cells of a widget with "Values shown" (planning#1640), in cell order. A device ticked for two values is two cells, and
  /// the hub takes one choice per device in a call, so the cells are read in rounds that never hold a device twice
  /// (`DeviceValueCells.rounds`): a widget with no repeated device is the one read it always was. A cell the hub did not answer
  /// for is not drawn.
  public static func read(
    cells: [DeviceCellAsk], signedInSlot: String?, tiles tileSource: WidgetTilesSource, values valueSource: WidgetValueSource,
    designs: @escaping DesignsAsk, log: PushKitLog?
  ) async -> [LevelDevice] {
    // A device id means nothing on another hub: only a cell picked on the server the widget reads is this server's device. A
    // cell of another one keeps its place in the picks (the round refuses and counts it) and gives no value and takes no tile.
    func own(_ index: Int) -> Int? {
      guard let pick = DevicePick(id: cells[index].pick), pick.slot == signedInSlot else { return nil }
      return pick.deviceId
    }
    var drawn: [Int: LevelDevice] = [:]
    for indices in DeviceValueCells.rounds(cells) {
      var ownValues: [Int: String] = [:]
      for index in indices {
        guard let value = cells[index].valueKey, let id = own(index) else { continue }
        ownValues[id] = value
      }
      let read = await round(
        picks: indices.map { cells[$0].pick }, ownValues: ownValues, signedInSlot: signedInSlot, tiles: tileSource, values: valueSource,
        designs: designs, log: log)
      for index in indices {
        guard let id = own(index) else { continue }
        drawn[index] = read.first { $0.pick == id }?.device
      }
    }
    // A device drawn more than once: each cell of a value the hub named is named after it. A device drawn once keeps its name.
    var times: [String: Int] = [:]
    for index in drawn.keys { times[cells[index].pick, default: 0] += 1 }
    return cells.indices.compactMap { index in
      guard let device = drawn[index] else { return nil }
      return (times[cells[index].pick] ?? 0) > 1 && device.ownValue != nil ? device.named(after: cells[index].label) : device
    }
  }

  /// One read in which no device is twice; `ownValues` is the person's own value per picked device id.
  static func round(
    picks: [String], ownValues: [Int: String], signedInSlot: String?, tiles tileSource: WidgetTilesSource,
    values valueSource: WidgetValueSource, designs: @escaping DesignsAsk, log: PushKitLog?
  ) async -> [(pick: Int, device: LevelDevice)] {
    let started = Date()
    let ids = DevicePicks.resolve(picks, signedInSlot: signedInSlot).deviceIds
    async let tilesRead = timed { await DevicesTilesRead.read(picks: picks, signedInSlot: signedInSlot, source: tileSource, log: log, choices: ownValues) }
    async let designsRead = timed { ids.isEmpty ? [:] : await designs(ids, nil, ownValues) }
    let (answer, tilesMs) = await tilesRead
    var (held, designsMs) = await designsRead
    guard !answer.tiles.isEmpty else { return [] }
    var tileOf: [Int: WatchTile] = [:]
    var standsIn: [Int: Int] = [:]
    for id in answer.deviceIds {
      guard let tile = tile(for: id, in: answer.tiles) else { continue }
      tileOf[id] = tile
      if let child = standIn(of: id, tile) { standsIn[id] = child }
    }
    var seen = Set<Int>()
    let changed = answer.deviceIds.filter { tileOf[$0] != nil && seen.insert($0).inserted && held[$0]?.standIn != standsIn[$0] }
    if !changed.isEmpty {
      let again = await timed { await designs(changed, standsIn.filter { changed.contains($0.key) }, ownValues) }
      designsMs += again.1
      for id in changed { held[id] = again.0[id] }
      let unread = changed.filter { again.0[$0] == nil }.count
      if unread > 0 { log?.warning("devices widget stand-in designs unread", ["asked": changed.count, "unread": unread]) }
    }
    let drawn: [(pick: Int, design: LevelDesign, tile: WatchTile)] = answer.deviceIds.compactMap { id in
      guard let design = held[id], design.standIn == standsIn[id], design.ownValue == ownValues[id], let tile = tileOf[id] else { return nil }
      return (id, design, tile)
    }
    let valuesStarted = Date()
    let data = await WidgetData.read(drawn.map(\.design.design), values: valueSource)
    let shown: [(pick: Int, device: LevelDevice)] = zip(drawn, data).map { pair, data in
      (pair.pick, LevelDevice(
        design: pair.design.design, tile: pair.tile, values: data.stamped(slot: signedInSlot).values, commands: pair.design.commands,
        controls: pair.design.controls, label: pair.tile.choiceFrom == nil ? nil : pair.tile.name, slot: signedInSlot,
        ownValue: ownValues[pair.pick]))
    }
    log?.info(
      "devices widget read",
      [
        "picked": answer.deviceIds.count, "tiles": answer.tiles.count, "drawn": shown.count, "reread": changed.count, "tilesMs": tilesMs,
        "designsMs": designsMs, "valuesMs": milliseconds(since: valuesStarted), "totalMs": milliseconds(since: started),
      ])
    if shown.count < answer.deviceIds.count {
      log?.warning("devices widget not drawn", ["picked": answer.deviceIds.count, "tiles": answer.tiles.count, "drawn": shown.count])
    }
    return shown
  }

  private static func timed<T>(_ work: () async -> T) async -> (T, Int) {
    let start = Date()
    let result = await work()
    return (result, milliseconds(since: start))
  }
}
