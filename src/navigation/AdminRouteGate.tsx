/**
 * AdminRouteGate — mounts `children` only for an administrator's session; anyone else lands on the home page.
 * See `admin-route-gate.ts` for the rule.
 */
import React from 'react'
import { View } from 'react-native'
import { Redirect } from 'expo-router'
import { useAdminVerdict } from '../data/use-me.js'
import { useTheme } from '../theme/theme-provider.js'
import { adminRouteDecision } from './admin-route-gate.js'

export function AdminRouteGate({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const decision = adminRouteDecision(useAdminVerdict())
  const { colors } = useTheme()
  if (decision === 'render') return <>{children}</>
  if (decision === 'redirect') return <Redirect href="/" />
  return <View style={{ flex: 1, backgroundColor: colors.background }} />
}
