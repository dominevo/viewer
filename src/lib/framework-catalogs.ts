/**
 * framework-catalogs — installs the Italian framework catalogs that ship inside
 * `@dominevo/types`, once, as a side effect of being imported.
 *
 * Since the state words and the remote-role names became CATALOG data
 * (`vocab:`, `caps:`), the shared readers (`stateLabel`, `remoteRoleLabel`, …)
 * answer in English unless the host installed the language. English is carried
 * by every phrase and never stored, so only `it` is installed; an unknown key
 * still reads as its English text.
 *
 * Import it from every module that calls a shared reader (`state-label.ts`,
 * `remote-layout.ts`) and from the i18n bootstrap.
 */
import { installFrameworkCatalog } from '@dominevo/types/client'
import capsIt from '@dominevo/types/i18n/caps/it.json'
import vocabIt from '@dominevo/types/i18n/vocab/it.json'

installFrameworkCatalog('caps', 'it', capsIt)
installFrameworkCatalog('vocab', 'it', vocabIt)
