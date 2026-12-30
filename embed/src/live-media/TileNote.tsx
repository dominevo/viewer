/** What a tile of the wall has to say, at its lower edge. It takes no touch. */
import type { ReactElement } from 'react'

export function TileNote({ text }: { readonly text: string }): ReactElement {
  return (
    <div className="absolute inset-0 z-10 transform-gpu flex items-end justify-center p-2 pointer-events-none">
      <span role="status" className="cs-chip rounded px-2 py-1 text-caption text-center line-clamp-3">
        {text}
      </span>
    </div>
  )
}
