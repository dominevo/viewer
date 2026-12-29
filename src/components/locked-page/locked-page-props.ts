/** The surface that shows a bundled page: a WebView on a phone (`LockedPage.tsx`), a sandboxed frame on the web (`LockedPage.web.tsx`). */

/** How the app reaches the page it drew. */
export interface LockedPagePort {
  readonly send: (message: object) => void
  /** Hands the bytes over whole; absent where the page can only be sent text. */
  readonly sendBytes?: (bytes: Uint8Array) => void
}

/** `process-ended`: the system ended the page, as it does with one that needs too much memory. */
export type LockedPageBroken = 'process-ended' | 'other'

export interface LockedPageProps {
  /** The imported `.html`. */
  readonly asset: number
  /** What the frame is called, for a screen reader. */
  readonly title: string
  /** The page is there to be written to; `null` when it goes away. */
  readonly onPort: (port: LockedPagePort | null) => void
  /** What the page said, unchecked. */
  readonly onMessage: (raw: unknown) => void
  /** The page cannot run here; `detail` is for the log. */
  readonly onBroken: (detail: string, why: LockedPageBroken) => void
  /** Behind the page until it paints. */
  readonly background: string
  readonly testID?: string
}
