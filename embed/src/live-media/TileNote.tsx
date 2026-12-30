/** What a tile of the wall has to say, at its lower edge. It takes no touch. */
import type { ReactElement } from 'react'

export interface TileNoteProps {
  readonly text: string
  /** The buttons at the lower edge never hide here: the note stands above them. */
  readonly isAboveButtons?: boolean
}

export function TileNote({ text, isAboveButtons = false }: TileNoteProps): ReactElement {
  const bottom = isAboveButtons ? 'pb-14' : 'pb-2'
  return (
    <div className={`absolute inset-0 z-10 transform-gpu flex items-end justify-center px-2 pt-2 ${bottom} pointer-events-none`}>
      <span role="status" className="cs-chip rounded px-2 py-1 text-caption text-center line-clamp-3">
        {text}
      </span>
    </div>
  )
}
