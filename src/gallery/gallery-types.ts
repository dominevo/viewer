import type { ReactNode } from 'react'

/** One block of the gallery: a shared component in one variant and one state, drawn from static fixtures. */
export interface GalleryEntry {
  /** The shared component's source file, repo-relative (`src/components/ui/Button.tsx`): what the coverage spec counts. */
  readonly file: string
  readonly component: string
  readonly variant: string
  readonly state: string
  /** Draw it. Static fixtures only; never a hub or API call. */
  readonly render: () => ReactNode
  /** For a block whose code loads on first use: loads it again if the last try failed (`useNewTry`). */
  readonly renew?: () => void
}

/** A grouped section of the gallery. */
export interface GallerySection {
  /** `v2.gallery.sections.<id>`. */
  readonly id: string
  readonly entries: readonly GalleryEntry[]
  /** Another app draws blocks here and has not registered them. */
  readonly incomplete?: boolean
}
