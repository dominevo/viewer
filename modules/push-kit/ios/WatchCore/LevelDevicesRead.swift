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
    designs: ([Int], [Int: Int]?) async -> [Int: LevelDesign], log: PushKitLog?
  ) async -> [LevelDevice] {
    let started = Date()
    let ids = DevicePicks.resolve(picks, signedInSlot: signedInSlot).deviceIds
    async let tilesRead = timed { await DevicesTilesRead.read(picks: picks, signedInSlot: signedInSlot, source: tileSource, log: log) }
    async let designsRead = timed { ids.isEmpty ? [:] : await designs(ids, nil) }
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
      let again = await timed { await designs(changed, standsIn.filter { changed.contains($0.key) }) }
      designsMs += again.1
      for id in changed { held[id] = again.0[id] }
      let unread = changed.filter { again.0[$0] == nil }.count
      if unread > 0 { log?.warning("devices widget stand-in designs unread", ["asked": changed.count, "unread": unread]) }
    }
    let drawn: [(design: LevelDesign, tile: WatchTile)] = answer.deviceIds.compactMap { id in
      guard let design = held[id], design.standIn == standsIn[id], let tile = tileOf[id] else { return nil }
      return (design, tile)
    }
    let valuesStarted = Date()
    let data = await WidgetData.read(drawn.map(\.design.design), values: valueSource)
    let shown = zip(drawn, data).map { pair, data in
      LevelDevice(
        design: pair.design.design, tile: pair.tile, values: data.stamped(slot: signedInSlot).values, commands: pair.design.commands,
        controls: pair.design.controls, label: pair.tile.choiceFrom == nil ? nil : pair.tile.name, slot: signedInSlot)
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
