/**
 * What the hub does not do yet, around its own session: a stream without pictures (`sound-only`, and `open` with
 * `pictures: false`). The session behind it still sends tiny pictures; they are taken out here, and confirmed as if a
 * page had them. Once the hub does it itself, this file goes.
 */
const HEADER_BYTES = 20
const SOUND_KINDS = new Set([3, 4])
const VIDEO_UNIT = 2
const MORE = 16
const ACK_EVERY_MS = 250

/** @param tell every message of either side: `(who, message)`. */
export function withoutPictures(carrierOf, tell) {
  return (events) => {
    /** After each message: the bytes that went, and the bytes the session handed over. */
    let marks = []
    let went = 0
    let handed = 0
    let arrived = 0
    let ackedAt = -Infinity
    const settle = () => {
      const last = marks.findLastIndex((mark) => mark.went <= arrived)
      if (last < 0) return
      const total = marks[last].handed
      marks = marks.slice(last + 1)
      queueMicrotask(() => events.confirmed(total))
    }
    const carrier = carrierOf({
      ...events,
      confirmed: (total) => {
        arrived = total
        settle()
      },
      text: (message) => {
        tell('phone', message)
        events.text(message)
      },
      binary: (message) => {
        tell('phone', message)
        events.binary(message)
      },
    })
    const taken = (bytes) => {
      handed += bytes
      marks.push({ went, handed })
    }
    const acknowledge = (message) => {
      const now = performance.now()
      if (message[0] !== VIDEO_UNIT || (message[1] & MORE) !== 0 || now - ackedAt < ACK_EVERY_MS) return
      ackedAt = now
      const view = new DataView(message.buffer, message.byteOffset, HEADER_BYTES)
      const ack = JSON.stringify({ t: 'ack', stream: view.getUint16(18), seq: view.getUint32(4), bufferMs: 0 })
      queueMicrotask(() => events.text(ack))
    }
    const send = carrier.send.bind(carrier)
    // The carrier itself goes back: the channel door also tells it what its connection does.
    return Object.assign(carrier, {
      send(message) {
        if (typeof message === 'string') {
          const parsed = JSON.parse(message)
          const said = parsed.t === 'welcome' ? JSON.stringify({ ...parsed, features: [...(parsed.features ?? []), 'sound-only'] }) : message
          went += Buffer.byteLength(said)
          taken(Buffer.byteLength(message))
          tell('hub', said)
          return send(said)
        }
        if (SOUND_KINDS.has(message[0])) {
          went += message.byteLength
          taken(message.byteLength)
          tell('hub', message)
          return send(message)
        }
        taken(message.byteLength)
        acknowledge(message)
        return settle()
      },
    })
  }
}
