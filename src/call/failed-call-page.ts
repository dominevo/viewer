/**
 * Which cameras have the page of a failed call up (planning#1756). A tap that leads to such a camera takes the page's
 * place in the stack: pushed over it, the dead call would be found again on the way back.
 */
const pages = new Set<{ readonly deviceId: number }>()

/** Returns what lets the page go. */
export function holdFailedCallPage(deviceId: number): () => void {
  const page = { deviceId }
  pages.add(page)
  return () => {
    pages.delete(page)
  }
}

export function isFailedCallCamera(path: string): boolean {
  const route = path.split('?')[0]
  return [...pages].some((page) => route === `/camera/${page.deviceId}`)
}
