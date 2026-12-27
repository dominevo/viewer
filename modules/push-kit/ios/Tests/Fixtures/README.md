Contract vectors for the Swift core. Generated, not hand-written; every key
here is a TEST-ONLY throwaway.

- `vector-*.json` (no `phone`) and `TEST-ONLY-keypair.json` / `-other.json`:
  `modules/push-kit/scripts/generate-contract-vectors.ts` runs the notification
  backend's own payload builder and encryption.
- `vector-phone-*.json` and `TEST-ONLY-keypair-phone*.json`:
  `modules/push-kit/scripts/generate-phone-style-vectors.ts` writes a
  phone-style key (bare PKCS#1 PEM, JWK, fingerprint) and seals with the HUB's
  encryptor (`addon-provider-personal-devices`, `encryptWithPublicKey`).
- `vector-alarm-*.json`: `modules/push-kit/scripts/generate-alarm-vectors.ts` runs the hub's own alarm button builder and
  push builder, for the phone-style key. They carry no hub address and no capability, because the hub writes none there.
- `content/paged-vectors.json`: copied from the hub (`packages/types/src/schemas/notification-content-paged-vectors.json`),
  a paged list and what it draws with and without a pager. `content/paged-two-lists.json` is this kit's own: the
  short and the paged list of one message. The `content/alarm-*.json` files are this kit's own too, in the
  shape the hub gives its alarm messages (planning#1550), with neutral names: `refused`, `armed`, `armed-many` (a section
  too long to list is its heading and count alone) and `triggered` (a count the hub capped, "15+").
- `designer/*.json`: written by the app's designer (`src/widgets/designer/__tests__/widget-native-fixtures.spec.ts`, `vitest -u`).
- `spark-labels.json`: where the numbers of a chart's extremes go, run by both `WidgetSparkLabelsTests` and `spark-labels.spec.ts`.
- `system/*.json`: the hub's documented answers of the four summaries of the system widgets (planning#1667), as written there.
