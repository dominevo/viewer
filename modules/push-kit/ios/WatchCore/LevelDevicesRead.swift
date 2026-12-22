import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// What a Devices widget draws (planning#1417): for each picked device its tile (`getTiles`), its design (`getDeviceDesigns`) and
// the reads that design asks for (`readValues`). A design carries no state; the tile and the values are the state.

public enum LevelDevicesRead {
  /// Whole milliseconds since `start`, for the timing lines.
  static func milliseconds(since start: Date) -> Int { Int(Date().timeIntervalSince(start) * 1000) }

  /// The devices in pick order. A device with no tile (the hub did not answer for it) or no design (gone, or not visible to the
  /// caller) is not drawn; the counts are logged, never an id or a name.
  ///
  /// The tiles and the designs depend only on the picked ids, so they are read together; the values depend on the designs and
  /// are asked in ONE read for every drawn device. The line "devices widget read" says where the time went (milliseconds and
  /// counts only).
  public static func read(
    picks: [String], signedInSlot: String?, tiles tileSource: WidgetTilesSource, values valueSource: WidgetValueSource,
    designs: ([Int]) async -> [Int: LevelDesign], log: PushKitLog?
  ) async -> [LevelDevice] {
    let started = Date()
    let ids = DevicePicks.resolve(picks, signedInSlot: signedInSlot).deviceIds
    async let tilesRead = timed { await DevicesTilesRead.read(picks: picks, signedInSlot: signedInSlot, source: tileSource, log: log) }
    async let designsRead = timed { ids.isEmpty ? [:] : await designs(ids) }
    let (answer, tilesMs) = await tilesRead
    let (held, designsMs) = await designsRead
    guard !answer.tiles.isEmpty else { return [] }
    let drawn: [(design: LevelDesign, tile: WatchTile)] = answer.deviceIds.compactMap { id in
      guard let design = held[id], let tile = answer.tiles.first(where: { $0.ref == .device(id) }) else { return nil }
      return (design, tile)
    }
    let valuesStarted = Date()
    let data = await WidgetData.read(drawn.map(\.design.design), values: valueSource)
    let shown = zip(drawn, data).map { pair, data in
      LevelDevice(
        design: pair.design.design, tile: pair.tile, values: data.stamped(slot: signedInSlot).values, commands: pair.design.commands,
        controls: pair.design.controls, slot: signedInSlot)
    }
    log?.info(
      "devices widget read",
      [
        "picked": answer.deviceIds.count, "tiles": answer.tiles.count, "drawn": shown.count, "tilesMs": tilesMs, "designsMs": designsMs,
        "valuesMs": milliseconds(since: valuesStarted), "totalMs": milliseconds(since: started),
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
