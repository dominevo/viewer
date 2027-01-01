/**
 * Whether the sheet around a piece of content is open. `SheetModal` says so; a retained or closing sheet keeps its
 * content mounted, and what must not outlive the sight of it (a shown secret) asks here. `true` outside any sheet.
 */
import { createContext, useContext } from 'react'

export const SheetOpenContext = createContext(true)

export function useSheetOpen(): boolean {
  return useContext(SheetOpenContext)
}
