/**
 * The addresses of the hub whose address the operator TYPED (planning#1231), under the address
 * field: the same chips as a hub found on the LAN. Choosing one rewrites the field; the field stays
 * the truth, so the selected chip is the one equal to what it holds.
 */
import React, { useMemo } from 'react'

import type { CandidateProbeDeps } from '../connection/candidate-probe.js'
import { addressChips, allChips, type HubAddressesAnswer } from '../connection/hub-addresses.js'
import { sameHubOrigin } from '../connection/hub-origin.js'
import { useAddressReach } from '../connection/use-address-reach.js'
import { HubAddressRow } from './HubAddressRow.js'

export interface TypedHubAddressesProps {
  readonly name: string
  readonly answer: HubAddressesAnswer
  /** What the address field holds now. */
  readonly typedUrl: string
  readonly pageProtocol: string | null
  readonly probeDeps: CandidateProbeDeps
  readonly onSelect: (url: string) => void
}

export function TypedHubAddresses({ name, answer, typedUrl, pageProtocol, probeDeps, onSelect }: TypedHubAddressesProps): React.JSX.Element | null {
  const chips = useMemo(() => addressChips(answer.addresses, pageProtocol), [answer, pageProtocol])
  const all = allChips(chips)
  const reach = useAddressReach(all.map((c) => c.url), probeDeps)
  if (all.length === 0) return null
  const selected = all.find((c) => sameHubOrigin(c.url, typedUrl))?.url ?? ''
  return (
    <HubAddressRow
      testID="typed-hub-addresses"
      name={name}
      version={answer.version}
      chips={chips}
      reach={reach}
      selectedUrl={selected}
      onSelect={onSelect}
      onUse={() => (selected === '' ? undefined : onSelect(selected))}
    />
  )
}
