# Dominevo

A multi-source camera app for React Native (Expo) supporting External hub, Separate NVR, ONVIF, and RTSP streams.

## Features

- Multiple camera sources: External hub, Separate NVR, ONVIF, RTSP
- WebRTC, MJPEG, and RTSP streaming
- Accessory hooks: Home Assistant, External hub
- SQLite local storage
- PWA support with responsive layout
- Internationalization (i18n)

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

   For development builds (required for WebRTC), see [DEVELOPMENT.md](./DEVELOPMENT.md).

## Platforms

- **Web/PWA**: `npx expo start --web`
- **iOS/Android**: Requires a development build (see [DEVELOPMENT.md](./DEVELOPMENT.md))

### Design gallery (no hub needed)

A page that draws the shared components in their variants and states from static samples, for capturing the
component set into a design file. Every block is named `Component / Variant=…, State=…` (visible text, `testID`
and `nativeID`); a light/dark switch re-themes it; nothing on it reaches a hub or needs an account.

```bash
npm install
npx expo start --web                  # open http://localhost:8081/dev/gallery
# or a static export you can serve anywhere:
EXPO_PUBLIC_DESIGN_GALLERY=1 npx expo export --platform web --output-dir dist-gallery
npx serve -s dist-gallery             # -s: single-page fallback; open /dev/gallery
```

A development run and a build made with `EXPO_PUBLIC_DESIGN_GALLERY=1` open `/dev/gallery` without signing in.
In any other build the route sends you to `/design-gallery`, which opens only for an administrator signed in to a
hub. A sheet or picker opens from its button, or on load with `/dev/gallery?open=<block id>`. A new shared
component under `src/components/ui/` needs a block in `src/gallery/entries/` (or an allowlist line with a reason
in `src/gallery/gallery-registry.ts`); `npm run test:v2` fails until it has one.

### PWA shell

`public/index.html` and `public/manifest.json` are RENDERED from
`public/index.template.html` / `public/manifest.template.json` by
`scripts/write-manifest-for-build.js` (every `build:web` target runs it; the
committed outputs are the root render for `npm run web`). Edit the templates.
The shell declares `viewport-fit=cover` and the iOS status-bar meta — that is
what makes `useSafeAreaInsets()` non-zero in an installed web app — and links
the manifest absolutely under the mount prefix, so "Add to Home Screen" works
from any route, not only from the mount root. An icon added before this
(a Safari bookmark, not an app) does not upgrade itself: remove it and add the
app again once.

## Docker (PWA)

The hosted PWA (https://viewer.dominevo.app) is the web export at base path `/`,
served by `web-server/server.ts` (Node 24, no dependencies): static files, the
SPA fallback, `/health`, and the Universal/App Link pair
(`/.well-known/apple-app-site-association`, `/apple-app-site-association`,
`/.well-known/assetlinks.json`). The hub-embedded build (`npm run build:orchestrator`,
base `/viewer`) is a different artifact and is not affected.

```bash
docker build -t dominevo-pwa .
docker run -p 8080:8080 -e DOMINEVO_ANDROID_CERT_SHA256=<sha256,...> dominevo-pwa
# or, after npm run build:web:
PORT=8080 node web-server/server.ts
```

## Deployment (Railway)

Deploys are done by Railway's native GitHub integration: the Railway service (project
"Dominevo", service `viewer-pwa`) has this repository (branch `main`, root `/`) as its source and
builds the `Dockerfile` on every push (`railway.json`: healthcheck `/health`). No workflow deploys
it — two mechanisms deploying one service is how you end up debugging which of them shipped.

**Setup:** on the Railway service, `APP_VARIANT` + `EXPO_PUBLIC_APP_VARIANT` (`production`),
`DOMINEVO_ANDROID_CERT_SHA256` (comma-separated SHA-256 signing-cert fingerprints; empty is a valid
file that simply fails Android auto-verification) and the custom domain `viewer.dominevo.app`
(Cloudflare record DNS-only, so Railway can issue the certificate).

## Learn more

- [Expo documentation](https://docs.expo.dev/)
- [Separate NVR docs](https://docs.frigate.video/)
- [External hub developer](https://developer.scrypted.app/)
