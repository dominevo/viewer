/**
 * A renewal still in flight when its session ends, or when another person signs
 * in, never lands (planning#1558): the vault, the caller and the certificate
 * counter all belong to the next session by then. And on the web, where the
 * vault is shared by every tab, another person's stored session is reported as
 * such and never as this session "renewed".
 */
import { describe, expect, it, vi } from 'vitest'
import { createSessionRenewer, type SessionVault } from '../session-renewer.js'
import type { RenewInput, RenewOutcome } from '../refresh-session.js'

function tokenOf(userId: string, session: number, expiresInS = 7200): string {
  const claims = { userId, session, cid: 'cred-1', exp: Math.floor(Date.now() / 1000) + expiresInS }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

const A_OLD = tokenOf('user-a', 1, -60)
const A_NEW = tokenOf('user-a', 2)
const REQUEST = { serverUrl: 'https://hub', currentToken: A_OLD, client: null }
const RENEWED_A: RenewOutcome = { status: 'renewed', token: A_NEW, refreshToken: 'csr_a2', supersededToken: null }

interface Vault extends SessionVault {
  token: string | null
  refresh: string | null
}

function vaultOf(token: string | null, refresh: string | null): Vault {
  const vault: Vault = {
    token,
    refresh,
    getToken: async () => vault.token,
    getRefreshToken: async () => vault.refresh,
    setSession: async (_id, write) => {
      vault.token = write.token
      if (write.refresh.kind === 'replace') vault.refresh = write.refresh.token
    },
  }
  return vault
}

/** A hub whose answers are released by hand, in the order they were asked. */
function heldHub() {
  const answers: ((outcome: RenewOutcome) => void)[] = []
  const renew = vi.fn((_input: RenewInput) => new Promise<RenewOutcome>((resolve) => answers.push(resolve)))
  return { renew, answers }
}

describe('a renewal in flight when its session is forgotten', () => {
  it('stores nothing and reports no session when the hub renewed it late', async () => {
    const vault = vaultOf(A_OLD, 'csr_a')
    const hub = heldHub()
    const renewer = createSessionRenewer({ vault, renew: hub.renew, crossTab: false })
    const pending = renewer.renew('s1', REQUEST)
    await vi.waitFor(() => expect(hub.answers).toHaveLength(1))
    await renewer.forget('s1')
    vault.token = null
    vault.refresh = null
    hub.answers[0]?.(RENEWED_A)
    expect(await pending).toEqual({ status: 'superseded' })
    expect(vault.token).toBeNull()
    expect(vault.refresh).toBeNull()
  })

  it('does not report a late refusal, and does not count it against the certificate', async () => {
    const onDeviceAnswer = vi.fn()
    const hub = heldHub()
    const renewer = createSessionRenewer({ vault: vaultOf(A_OLD, 'csr_a'), renew: hub.renew, crossTab: false, onDeviceAnswer })
    const pending = renewer.renew('s1', REQUEST)
    await vi.waitFor(() => expect(hub.answers).toHaveLength(1))
    await renewer.forget('s1')
    hub.answers[0]?.({ status: 'refused', deviceRefusal: 'revoked' })
    expect(await pending).toEqual({ status: 'superseded' })
    expect(onDeviceAnswer).not.toHaveBeenCalled()
  })

  it('is not joined by the next session, which renews with its own token', async () => {
    const vault = vaultOf(A_OLD, 'csr_a')
    const hub = heldHub()
    const renewer = createSessionRenewer({ vault, renew: hub.renew, crossTab: false })
    const late = renewer.renew('s1', REQUEST)
    await vi.waitFor(() => expect(hub.answers).toHaveLength(1))
    await renewer.forget('s1')
    vault.token = tokenOf('user-b', 1)
    vault.refresh = 'csr_b'
    const next = renewer.renew('s1', { ...REQUEST, currentToken: vault.token })
    await vi.waitFor(() => expect(hub.answers).toHaveLength(2))
    expect(hub.renew.mock.calls[1]?.[0].refreshToken).toBe('csr_b')
    hub.answers[0]?.(RENEWED_A)
    expect(await late).toEqual({ status: 'superseded' })
    // The late one must not free the single flight of the running one.
    const joined = renewer.renew('s1', { ...REQUEST, currentToken: vault.token })
    const renewedB = tokenOf('user-b', 2)
    hub.answers[1]?.({ status: 'renewed', token: renewedB, refreshToken: 'csr_b2', supersededToken: null })
    expect(await next).toMatchObject({ status: 'renewed', token: renewedB })
    expect(await joined).toMatchObject({ status: 'renewed', token: renewedB })
    expect(hub.renew).toHaveBeenCalledTimes(2)
  })

  it('has finished writing by the time forget resolves, so what is cleared next stays cleared', async () => {
    const vault = vaultOf(A_OLD, 'csr_a')
    let finishWrite: () => void = () => undefined
    const write = vault.setSession
    vault.setSession = async (id, session) => {
      await new Promise<void>((resolve) => (finishWrite = resolve))
      await write(id, session)
    }
    const renewer = createSessionRenewer({ vault, renew: async () => RENEWED_A, crossTab: false })
    const pending = renewer.renew('s1', REQUEST)
    await new Promise((resolve) => setTimeout(resolve, 5))
    let tokenWhenForgotten: string | null = null
    const forgotten = renewer.forget('s1').then(() => {
      tokenWhenForgotten = vault.token
    })
    finishWrite()
    await forgotten
    expect(tokenWhenForgotten).toBe(A_NEW)
    expect(await pending).toEqual({ status: 'superseded' })
  })
})

describe('another tab signed somebody else in', () => {
  it('reports the other person instead of adopting his token as a renewal', async () => {
    const tokenB = tokenOf('user-b', 1)
    const hub = heldHub()
    const renewer = createSessionRenewer({ vault: vaultOf(tokenB, 'csr_b'), renew: hub.renew, crossTab: true })
    expect(await renewer.renew('s1', REQUEST)).toEqual({ status: 'replaced', token: tokenB })
    expect(hub.renew).not.toHaveBeenCalled()
  })

  it('reports him too when his stored token had to be renewed first', async () => {
    const renewedB = tokenOf('user-b', 2)
    const vault = vaultOf(tokenOf('user-b', 1, -60), 'csr_b')
    const renewer = createSessionRenewer({
      vault,
      renew: async () => ({ status: 'renewed', token: renewedB, refreshToken: 'csr_b2', supersededToken: null }),
      crossTab: true,
    })
    expect(await renewer.renew('s1', REQUEST)).toEqual({ status: 'replaced', token: renewedB })
    expect(vault.refresh).toBe('csr_b2')
  })

  it('does not overwrite him when he signed in while this tab was renewing', async () => {
    const vault = vaultOf(A_OLD, 'csr_a')
    const hub = heldHub()
    const renewer = createSessionRenewer({ vault, renew: hub.renew, crossTab: true })
    const pending = renewer.renew('s1', REQUEST)
    await vi.waitFor(() => expect(hub.answers).toHaveLength(1))
    const tokenB = tokenOf('user-b', 1)
    vault.token = tokenB
    vault.refresh = 'csr_b'
    hub.answers[0]?.(RENEWED_A)
    expect(await pending).toEqual({ status: 'replaced', token: tokenB })
    expect(vault.token).toBe(tokenB)
    expect(vault.refresh).toBe('csr_b')
  })

  it('is not signed out when this tab’s renewal is refused after he signed in', async () => {
    const vault = vaultOf(A_OLD, 'csr_a')
    const hub = heldHub()
    const onDeviceAnswer = vi.fn()
    const renewer = createSessionRenewer({ vault, renew: hub.renew, crossTab: true, onDeviceAnswer })
    const pending = renewer.renew('s1', REQUEST)
    await vi.waitFor(() => expect(hub.answers).toHaveLength(1))
    const tokenB = tokenOf('user-b', 1)
    vault.token = tokenB
    vault.refresh = 'csr_b'
    hub.answers[0]?.({ status: 'refused', deviceRefusal: 'revoked' })
    expect(await pending).toEqual({ status: 'replaced', token: tokenB })
    // The refusal still counts against the certificate of the session that asked.
    expect(onDeviceAnswer).toHaveBeenCalledWith('s1', 'https://hub', { kind: 'refusal', reason: 'revoked' })
  })

  it('still adopts the same person’s newer token', async () => {
    const hub = heldHub()
    const renewer = createSessionRenewer({ vault: vaultOf(A_NEW, 'csr_a2'), renew: hub.renew, crossTab: true })
    expect(await renewer.renew('s1', REQUEST)).toMatchObject({ status: 'renewed', token: A_NEW })
  })
})
