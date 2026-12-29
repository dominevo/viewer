/** Made-up photos for the specs, byte by byte: a tiny JPEG with everything a camera may write about it. */

export const segment = (marker: number, content: readonly number[]): number[] => [0xff, marker, (content.length + 2) >> 8, (content.length + 2) & 0xff, ...content]
export const text = (value: string): number[] => [...value].map((char) => char.charCodeAt(0))

export const PLACE = 'GPSLatitude 1.0'
export const DEVICE = 'Made-up camera'
export const COMMENT = 'a note'
export const TRAILER = 'a clip after the photo'
export const HIDDEN = 'words in a segment'

const JFIF_PLAIN = segment(0xe0, [...text('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0])
const JFIF_WITH_PREVIEW = segment(0xe0, [...text('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 1, 1, 9, 9, 9])
const ADOBE = segment(0xee, [...text('Adobe'), 0, 100, 0, 0, 0, 0, 1])
const TABLE = segment(0xdb, [0, ...Array.from({ length: 64 }, () => 1)])
/** 640 wide, 480 high. */
const FRAME = segment(0xc0, [8, 480 >> 8, 480 & 0xff, 640 >> 8, 640 & 0xff, 1, 1, 0x11, 0])
/** The coded picture has an escaped FF and a restart marker in it, neither of which ends it. */
const SCAN = [...segment(0xda, [1, 1, 0, 0, 63, 0]), 1, 2, 0xff, 0, 3, 0xff, 0xd0, 4]
const END = [0xff, 0xd9]

/** The clean photo with these segments before its tables. */
export const photoWith = (...segments: readonly (readonly number[])[]): Uint8Array => new Uint8Array([0xff, 0xd8, ...JFIF_PLAIN, ...segments.flat(), ...TABLE, ...FRAME, ...SCAN, ...END])

/** As it comes from a camera. */
export const PHOTO_WITH_EVERYTHING = new Uint8Array([
  0xff, 0xd8,
  ...JFIF_WITH_PREVIEW,
  ...segment(0xe1, text(`Exif\0\0${PLACE} ${DEVICE}`)),
  ...segment(0xe2, text('ICC_PROFILE')),
  ...segment(0xfe, text(COMMENT)),
  ...ADOBE, ...TABLE, ...FRAME, ...SCAN, ...END,
  ...text(TRAILER),
])
/** The same picture with nothing said about it. */
export const PHOTO_CLEAN = new Uint8Array([0xff, 0xd8, ...JFIF_PLAIN, ...ADOBE, ...TABLE, ...FRAME, ...SCAN, ...END])
