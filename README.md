# MaClips

Phone-first 9:16 clipper. This repo is the source of the current app.

Open the live Netlify URL, add it to your Home Screen, pick a take from Photos or record one, then say what to keep. Video never uploads.

Website functions on this GitHub `main` branch:

- `GET /api/health` — whether the AI Gateway is injected
- `POST /api/suggest` — prompt + timestamps only; returns a clip plan
- `POST /api/illustrate` — short sticker prompt only; no video

Empty and viral prompts pick a hook → tension → payoff sequence. **Story art** draws animated overlays on export. `/api/illustrate` can add Gemini stickers when the Netlify AI Gateway is on.

## On your phone

1. Open the live `*.netlify.app` URL in Safari (iPhone) or Chrome (Android).
2. Add MaClips to your Home Screen so it opens as a full-screen app.
3. Tap **Photos** or **Record**, then type what to keep and tap **Clip**.
4. Keep or skip each clip, then tap **Save clip**.
5. iPhone opens the share sheet. Android shares or downloads a 9:16 file.

Use Safari 18+ or Chrome. Export runs on the phone, so keep the tab open until it finishes.

## Go live

Import **this** GitHub repo in Netlify: `https://github.com/theMharcqk/maclips`

- Production branch: `main`
- Base directory: leave empty (repo root). `netlify.toml` sets `base = "/"` so a leftover UI value cannot break the parse.
- Build command: `npm test && npm run build`
- Publish directory: `dist`
- Node: `22` (from `.nvmrc`)

1. After the first production deploy, enable **AI** / AI Gateway in the Netlify site settings so `/api/suggest` can use `gpt-4o-mini` and `/api/illustrate` can use `gemini-2.5-flash-image`.
2. Do not set your own provider API keys. The functions read Netlify’s injected gateway vars only.
3. Open the HTTPS URL on your phone and add it to the Home Screen. The header pill shows **AI on** after health succeeds.

Without the gateway, clipping and story overlays still run on-device.

## Local

```bash
npm install
npm test
npm run dev
```
