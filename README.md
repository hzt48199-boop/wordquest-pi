# WordQuest — Learn English Words Daily

Pi Next Hackathon entry: a word-spelling game ported from the WeChat minigame
「爱记单词闯关」. 4 word banks (Daily / CET-4&6 / IELTS / TOEFL) × 50 levels ×
10 words = 2,000 words, with pronunciation + example-sentence audio.

- Live site (GitHub Pages): https://hzt48199-boop.github.io/wordquest-pi/
- Pi SDK 2.0, sandbox first (`PI_SANDBOX = true` in `app.js`). Only Pi login,
  only Pi payments. Outside Pi Browser the app runs in guest trial mode
  (Daily level 1 free).
- Prices: one bank 1 Pi, all-access 3 Pi, 500 coins 0.5 Pi.

## Files

| Path | What it is |
|---|---|
| `index.html` | Shell: Pi header bar, canvas stage, shop modal, footer |
| `app.js` | Pi SDK init / login / shop / payments, guest mode |
| `game.js` | Game logic (ported from the WeChat minigame) + sprite audio player |
| `banks.js` | 2,000 words with Chinese meaning, pinyin, example sentences |
| `wx-shim.js` | Minimal `wx.*` shim (canvas, storage, touch) so `game.js` runs on the web |
| `audio-sprites/index.json` | Per-word start/duration inside each sprite file |
| `audio-data/*.js` | The 40 sprite MP3s as base64 chunks, loaded on demand |
| `audio-sprites/*.mp3` | **Build source only, not deployed** (see below) |
| `api/payments/*.js` | Vercel serverless approve/complete (needs `PI_API_KEY`) |
| `tools/` | Dev tools: sprite builder, missing-audio regen, test server |
| `previews/` | Screenshots (home / levels / play / solved / done) + `og-image.png` |

## Why audio is base64 chunks

The GitHub connector's `push_files` accepts UTF-8 text only (≤16 MiB per
snapshot), so binary MP3s cannot be pushed into this repo. The 40 sprite
MP3s (20.4 MB) are therefore shipped as `audio-data/<key>.js` base64 chunks
(27.2 MB total, split across two commits). `game.js` loads a chunk on demand
the first time a word from that sprite is played, decodes it to a `blob:` URL
and seeks inside it — same playback behavior as the MP3 files.

To rebuild the chunks after re-generating sprites:

```
node tools/build-sprites.mjs   # rebuild audio-sprites/*.mp3 + index.json
node tools/build-audio-data.mjs  # rebuild audio-data/*.js from the mp3s
```

`audio-sprites/*.mp3` are the build source and are kept out of the deployed
site; the player falls back to fetching them directly when they exist (local
dev, or a host that serves binaries such as Vercel).

## Payments backend

`api/payments/approve.js` and `complete.js` are Vercel serverless functions.
They call `https://api.minepi.com/v2/payments/{id}/approve|complete` with the
`PI_API_KEY` environment variable (the Server API Key from the Pi Developer
Console — never put it in frontend code). On GitHub Pages there is no backend,
so the shop shows a clear "backend not configured" message instead of
charging anything; deploy this same repo to Vercel and set `PI_API_KEY` to
enable real (sandbox) payments.

**Live backend (2026-12-09, Testnet):** the same approve/complete logic is
deployed on Modal as `wordquest-pi-payments`
(`https://charityboxcbox--wordquest-pi-payments-serve.us-east.modal.run`,
code in `../pi-payments-backend/app.py`, key in Modal secret `pi-api-key`).
`app.js` points its `/api/payments/*` calls at that URL when served from
`github.io`, so Pi Browser Test-Pi payments work end to end on the live site.
Local dev (`tools/test-server.mjs`) still uses its mock backend.

## Local verification

```
node tools/test-server.mjs 8901   # static server + mock /api/payments/*
```

The full harness (18 game/Pi-flow checks, fake Pi SDK) was run against this
server on 2026-12-09: 19/19 passed with the MP3 files removed, proving the
embedded-audio path works. Guest mode (no Pi SDK) was verified separately on
the real `index.html`.

## Submission checklist (things the owner still has to do)

- [ ] Enable GitHub Pages on this repo (Settings → Pages → Deploy from branch
      `main`, folder `/ (root)`) — the live URL above only works after this.
- [ ] Register the app in the Pi Developer Console (Pi Browser) and set the
      PiNet URL to the live URL above; create the Server API Key.
- [ ] Complete Pi KYC (required for Mainnet listing).
- [ ] Flip `PI_SANDBOX` to `false` in `app.js` and redeploy before Mainnet.
- [ ] Record a demo video (≤3 min, public on YouTube) and submit before
      2027-01-06 10:59 Baghdad.
- [ ] Optional: deploy this repo to Vercel + set `PI_API_KEY` so payments
      work end to end; on Pages the shop degrades gracefully (no charge).
- [ ] Optional: upload `previews/og-image.png` via the GitHub web UI (binary
      files cannot be pushed through the connector, so the og:image meta
      currently 404s on Pages).
