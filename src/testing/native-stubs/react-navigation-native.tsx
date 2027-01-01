/**
 * `@react-navigation/native` under vitest: no navigator around the mounted tree, which is what an app with a single page
 * is. A spec that drives a navigator mocks the module itself.
 */
import React from 'react'

export const NavigationContext = React.createContext<undefined>(undefined)

export function NavigationIndependentTree({ children }: { readonly children?: React.ReactNode }): React.ReactElement {
  return <>{children}</>
}
