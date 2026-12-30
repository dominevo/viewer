/** What a tile of the wall has to say, at its lower edge. Only its button takes a touch. */
import type { ReactElement } from 'react'

export interface TileNoteProps {
  readonly text: string
  /** The buttons at the lower edge never hide here: the note stands above them. */
  readonly isAboveButtons?: boolean
  /** What the person can do about it. */
  readonly action?: { readonly label: string; readonly onPress: () => void }
}

export function TileNote({ text, isAboveButtons = false, action }: TileNoteProps): ReactElement {
  const bottom = isAboveButtons ? 'pb-14' : 'pb-2'
  return (
    <div
      className={`absolute inset-0 z-10 transform-gpu flex flex-col items-center justify-end gap-1 px-2 pt-2 ${bottom} pointer-events-none`}
    >
      <span role="status" className="cs-chip rounded px-2 py-1 text-caption text-center line-clamp-3">
        {text}
      </span>
      {action === undefined ? null : (
        <button
          type="button"
          className="cs-chip rounded px-3 py-2 text-caption font-semibold pointer-events-auto"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            action.onPress()
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  )
}
