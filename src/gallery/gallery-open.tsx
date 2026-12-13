import { createContext, useContext } from 'react'

/** The block id a sheet entry opens on mount (`?open=<id>` on the route): a sheet cannot sit in the page, so a capture asks for it. */
const GalleryOpenContext = createContext<string | null>(null)

export const GalleryOpenProvider = GalleryOpenContext.Provider

export function useGalleryOpen(): string | null {
  return useContext(GalleryOpenContext)
}
