/**
 * Whose certificate may sign in by itself (planning#1562). It is one per hub
 * and stays its owner's while somebody else uses the app; armed again by that
 * person's password, it would open the app as its owner when his session ends.
 */
import { describe, expect, it } from 'vitest'
import { usernameOf } from '../../auth/session-token.js'
import { loginWithCertificate, setAutoLogin, setAutoLoginAfterSignIn } from '../device-session.js'
import { enrollWithCode } from '../enrollment.js'
import { CHALLENGE, DAY, HUB_KEY, LOGIN_OK, TARGET, enrolled, rig, scriptedHub, type Rig } from './helpers.js'

const NOW = 1_000_000
const OWNER = { userId: 'u1', username: 'wife' }
const GUEST = { userId: 'u2', username: 'guest' }

function tokenOf(claims: Readonly<Record<string, string>>): string {
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

const armed = async (r: Rig): Promise<boolean | undefined> => (await r.store.get(HUB_KEY))?.autoLogin

/** An enrolled device; `userId` absent = a record written by an older version. */
async function device(autoLogin: boolean, userId?: string): Promise<Rig> {
  const r = rig(scriptedHub({}).fetchFn)
  await enrolled(r, { autoLogin })
  const record = await r.store.get(HUB_KEY)
  if (record !== null && userId !== undefined) await r.store.put(HUB_KEY, { ...record, userId })
  return r
}

describe('a sign-in by another way', () => {
  it('of the owner lifts the pause', async () => {
    const r = await device(false, 'u1')
    await setAutoLoginAfterSignIn(r.deps, HUB_KEY, tokenOf(OWNER))
    expect(await armed(r)).toBe(true)
  })

  it('of the owner lifts it on a record that has only the name', async () => {
    const r = await device(false)
    await setAutoLoginAfterSignIn(r.deps, HUB_KEY, tokenOf(OWNER))
    expect(await armed(r)).toBe(true)
  })

  it.each([
    ['of somebody else', 'u1', tokenOf(GUEST)],
    ['of somebody else, on a record that has only the name', undefined, tokenOf(GUEST)],
    ['of a new user with the owner’s old name', 'u1', tokenOf({ ...GUEST, username: 'wife' })],
    ['of a person nobody can name', 'u1', 'opaque'],
  ])('%s stops the certificate, even one that was not paused', async (_label, userId, token) => {
    const r = await device(true, userId)
    await setAutoLoginAfterSignIn(r.deps, HUB_KEY, token)
    expect(await armed(r)).toBe(false)
  })
})

describe('the record names its owner', () => {
  it('from the enrollment on', async () => {
    const hub = scriptedHub({
      'auth.completeEnrollment': () => ({
        ok: true,
        credentialId: 'cred-9',
        certPem: 'PEM-A',
        chainPem: 'chain',
        notAfter: NOW + 365 * DAY,
        user: { id: 'u1', username: 'wife' },
      }),
    })
    const r = rig(hub.fetchFn, () => NOW)
    await enrollWithCode(r.deps, { target: TARGET, deviceName: 'phone', platform: 'ios', code: 'code-1' })
    expect((await r.store.get(HUB_KEY))?.userId).toBe('u1')
  })

  it('from its next login, for a record written by an older version', async () => {
    const hub = scriptedHub({
      'auth.getDeviceChallenge': () => CHALLENGE(),
      'auth.loginWithDeviceCertificate': () => LOGIN_OK(NOW + 300 * DAY),
    })
    const r = rig(hub.fetchFn)
    await enrolled(r)
    await loginWithCertificate(r.deps, TARGET)
    expect((await r.store.get(HUB_KEY))?.userId).toBe('u1')
  })
})

describe('a sign-out while the certificate is signing in', () => {
  /** A hub on which the person signs out before the login is answered. */
  async function signedOutMeanwhile(automatic: boolean): Promise<Rig> {
    const answers = scriptedHub({
      'auth.getDeviceChallenge': () => CHALLENGE(),
      'auth.loginWithDeviceCertificate': () => LOGIN_OK(NOW + 300 * DAY),
    })
    const r = rig(async (url, init) => {
      if (url.includes('loginWithDeviceCertificate')) await setAutoLogin(r.deps, HUB_KEY, false)
      return answers.fetchFn(url, init)
    })
    await enrolled(r)
    expect((await loginWithCertificate(r.deps, TARGET, { automatic })).status).toBe('signed-in')
    return r
  }

  it('keeps the pause when nobody asked for that login', async () => {
    expect(await armed(await signedOutMeanwhile(true))).toBe(false)
  })

  it('is lifted by a login the person tapped', async () => {
    expect(await armed(await signedOutMeanwhile(false))).toBe(true)
  })
})

describe('the name in a session token', () => {
  it('is read when there, and null otherwise', () => {
    expect(usernameOf(tokenOf(OWNER))).toBe('wife')
    expect(usernameOf(tokenOf({ userId: 'u1' }))).toBeNull()
    expect(usernameOf('opaque')).toBeNull()
  })
})
