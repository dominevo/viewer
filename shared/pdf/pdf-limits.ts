/** The bounds of the PDF view, in one place (planning#1577). Starting values; the notes ask for a measure on a real phone. */
export const PDF_LIMITS = {
  /** The whole file is held in memory twice while it is handed to the page (app and page). */
  maxFileBytes: 25 * 1024 * 1024,
  /** A file can claim any number of pages; each one costs a layout slot, not a canvas. */
  maxPages: 10_000,
  /** Pages with a canvas at the same time, whatever the zoom. */
  maxDrawnPages: 12,
  /** Device pixels of one page's canvas (4 bytes each): 32 MB. Above it the page is drawn smaller and stretched. */
  maxPagePixels: 8_000_000,
  /** Device pixels of all canvases together: 96 MB. */
  maxTotalPixels: 24_000_000,
  /** Longest side of a canvas; older phones refuse more. */
  maxCanvasSide: 8_192,
  /** An image inside the PDF with more pixels than this is not decoded (a 600 dpi A4 scan has 35 million). */
  maxImagePixels: 40_000_000,
  minZoom: 0.5,
  maxZoom: 4,
  /** Browsers stop laying out content at about 16.7 million pixels. */
  maxContentHeight: 16_000_000,
  /** Text of one page given to a screen reader. */
  maxPageTextChars: 20_000,
  /** Raw bytes in one message to the phone's page. A multiple of 3, so every part is whole base64. */
  chunkBytes: 393_216,
  /**
   * From the page's place on the screen to its first word: 2.25 MB read from the phone's files, or 750 KB from the hub
   * (300 kbit/s is enough). A page that cannot load says nothing at all, so this is how long the person waits for the reason.
   */
  helloMs: 20_000,
  /** No byte of the file for this long: the download is dead. A slow one that goes on is left alone. */
  downloadIdleMs: 30_000,
  /** No word from the page for this long while it opens the file: it is not coming. */
  silenceMs: 60_000,
} as const
