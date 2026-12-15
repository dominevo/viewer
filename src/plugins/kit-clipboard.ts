/**
 * `useKitClipboard` — copy text to the clipboard. Native goes through `expo-clipboard` (loaded on demand by
 * `copyText`, so a binary without it answers `false` instead of crashing); the web uses the async clipboard API
 * and falls back to a selected textarea where that API is missing (a hub served over plain http).
 */
import { useCallback } from 'react'
import { Platform } from 'react-native'

import { copyText } from '../lib/copy-text.js'

export interface KitClipboard {
  /** `true` when the text reached the clipboard; never throws. */
  readonly copy: (text: string) => Promise<boolean>
}

function copyWithSelection(text: string): boolean {
  if (typeof document === 'undefined' || document.body === null) return false
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.appendChild(field)
  try {
    field.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.body.removeChild(field)
  }
}

export async function copyToKitClipboard(text: string): Promise<boolean> {
  if (await copyText(text)) return true
  return Platform.OS === 'web' ? copyWithSelection(text) : false
}

export function useKitClipboard(): KitClipboard {
  const copy = useCallback((text: string) => copyToKitClipboard(text), [])
  return { copy }
}
