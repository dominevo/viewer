/** A certificate of this machine for a few hours, signed by an authority made for it. Both live in `dir`. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import path from 'node:path'

export function makeCertificate(dir, names) {
  const at = (name) => path.join(dir, name)
  const openssl = (...args) => execFileSync('openssl', args, { stdio: ['ignore', 'ignore', 'pipe'] })
  const subject = names.map((name) => `${isIP(name) ? 'IP' : 'DNS'}:${name}`).join(',')
  writeFileSync(at('ca.cnf'), '[req]\ndistinguished_name=dn\nx509_extensions=v3\n[dn]\n[v3]\nbasicConstraints=critical,CA:true\nkeyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\n')
  writeFileSync(at('leaf.cnf'), `basicConstraints=CA:false\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=${subject}\n`)
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', at('ca.key'))
  openssl('req', '-x509', '-new', '-key', at('ca.key'), '-sha256', '-days', '2', '-subj', '/CN=Live call test authority', '-config', at('ca.cnf'), '-out', at('ca.pem'))
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', at('leaf.key'))
  openssl('req', '-new', '-key', at('leaf.key'), '-subj', '/CN=live-call-test', '-config', at('ca.cnf'), '-out', at('leaf.csr'))
  openssl('x509', '-req', '-in', at('leaf.csr'), '-CA', at('ca.pem'), '-CAkey', at('ca.key'), '-set_serial', String(Date.now()), '-sha256', '-days', '2', '-extfile', at('leaf.cnf'), '-out', at('leaf.pem'))
  openssl('x509', '-in', at('ca.pem'), '-outform', 'der', '-out', at('ca.der'))
  return { key: readFileSync(at('leaf.key')), cert: readFileSync(at('leaf.pem')), authority: at('ca.der') }
}
