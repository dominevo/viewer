import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { SelectorLabels } from '@dominevo/ui-library/headless'

/** The selector's strings in the app's language; the shared core has none. */
export function useSelectorLabels(): SelectorLabels {
  const { t } = useTranslation()
  return useMemo(
    () => ({
      all: t('v2.selector.all'),
      clear: t('v2.selector.clear'),
      done: t('v2.selector.done'),
      searchPlaceholder: t('v2.selector.searchPlaceholder'),
      noMatches: t('v2.selector.noMatches'),
      loading: t('v2.selector.loading'),
      failed: t('v2.selector.failed'),
      retry: t('v2.selector.retry'),
      noOptions: t('v2.selector.noOptions'),
    }),
    [t],
  )
}
