Contract vectors for the Swift core. Generated, not hand-written; every key
here is a TEST-ONLY throwaway.

- `vector-*.json` (no `phone`) and `TEST-ONLY-keypair.json` / `-other.json`:
  `modules/push-kit/scripts/generate-contract-vectors.ts` runs the notification
  backend's own payload builder and encryption.
- `vector-phone-*.json` and `TEST-ONLY-keypair-phone*.json`:
  `modules/push-kit/scripts/generate-phone-style-vectors.ts` writes a
  phone-style key (bare PKCS#1 PEM, JWK, fingerprint) and seals with the HUB's
  encryptor (`addon-provider-personal-devices`, `encryptWithPublicKey`).
- `content/paged-vectors.json`: copied from the hub (`packages/types/src/schemas/notification-content-paged-vectors.json`),
  a paged list and what it draws with and without a pager. `content/paged-two-lists.json` is this kit's own: the
  short and the paged list of one message.
