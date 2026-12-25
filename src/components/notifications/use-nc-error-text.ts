/**
 * What an editor shows for a failed request: the app's own errors translated
 * (`nc-errors.ts`), a hub refusal verbatim (`RuleErrorBanner` says why). The
 * caller says whether it asked for a `read` or a `command`: with no answer the
 * two mean different things.
 */
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { ncCommandErrorKey, ncReadErrorKey } from '../../data/nc-errors.js'

export type NcErrorText = (error: Error | null | undefined) => string | null

export type NcRequestKind = 'read' | 'command'

export function useNcErrorText(asked: NcRequestKind): NcErrorText {
  const { t } = useTranslation()
  return useCallback(
    (error: Error | null | undefined): string | null => {
      if (error === null || error === undefined) return null
      const key = asked === 'read' ? ncReadErrorKey(error) : ncCommandErrorKey(error)
      return key !== undefined ? t(key) : error.message
    },
    [asked, t],
  )
}
