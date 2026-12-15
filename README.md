# Emberloom

> Draw a character. Give it a voice. Swing it through a painted city at dusk.

[![CI](https://github.com/maximusmaximus/emberloom/actions/workflows/ci.yml/badge.svg)](https://github.com/maximusmaximus/emberloom/actions/workflows/ci.yml)

**Emberloom** is a local-first, installable creative web application (PWA) built from version **0.1.1** of the **[Duskloom specification](https://github.com/maximusmaximus/duskloom)**. Turn one drawing, upload, or camera capture into a pixel sprite sheet, a lightly rigged puppet, a deterministic generative soundtrack, a playable sunset skyline, and shareable Postcards with edge-rendered 1200×630 Open Graph images.

- **GitHub Pages demo:** <https://maximusmaximus.github.io/emberloom/>
- **Specification:** [maximusmaximus/duskloom](https://github.com/maximusmaximus/duskloom) (`v0.1.1`)

## Animated Loading Logo

Emberloom ships **"The thread and the sun"** inline in the HTML head (under 3 KB, zero external requests), with tiered special effects and a static reduced-motion final frame:

![Emberloom animated loading logo — The thread and the sun](docs/logo-preview.svg)

## Modules

| Module | What you can do | Sensors & fallbacks |
| --- | --- | --- |
| **Atelier** | Draw, upload or snap a character into idle/walk/run/jump sprite sheets, auto-mirrored cycles, and JSON atlases | Rear camera capture with canvas drawing, upload & sample fallbacks |
| **Puppet** | Split layers (head, eyes, mouth, hair, body), drive mesh-deform rig, and run a 9-pose + blink-during-speech motion check | Front camera, gyro tilt, mic level with pointer & slider fallbacks |
| **Score** | Grow a reproducible Web Audio soundtrack from palette HSL and mood; export 30s WAV and recipe JSON | Live mic pitch/beat with mood, pitch sliders & tap-tempo fallbacks |
| **Skyline** | Swing your character between painted towers at sunset with Three.js (WebGPU-ready / WebGL 2 fallback) and dynamic Score tie-in | Paired phone gyro controller, local tilt, keyboard & touch buttons |
| **Postcard** | Share creations from every module with unlisted links and 1200×630 edge-rendered OG PNGs, or download offline cards | Works offline (card & `.duskloom` bundle) or online after Google sign-in |
| **Vault** | Keep creations locally in IndexedDB & OPFS, organize collections, Pocket & Stamps, remix, `.duskloom` ZIP export/import, and optional Google sync | Local-first with optional Google Identity Services cloud sync |

## Cloudflare Architecture

```mermaid
flowchart TB
  Browser["PWA Shell (Vite + React + IndexedDB/OPFS)"]
  Worker["Cloudflare Worker (Assets, API, Share, OG, Pair)"]
  DO["Durable Object: PairRoom (WebSocket Hibernation)"]
  D1[("D1: accounts, creations, shares, reports")]
  R2[("R2: blobs & cached 1200x630 OG PNGs")]
  KV[("KV: sessions, nonces, pair codes, rate limits")]
  AE[("Analytics Engine: cookieless metrics")]
  TS["Cloudflare Turnstile"]
  Google["Google Identity Services (on-demand)"]

  Browser --> Worker
  Worker --> D1
  Worker --> R2
  Worker --> KV
  Worker --> AE
  Worker --> TS
  Worker --> DO
  Browser -. "ID token on sign-in" .-> Google
```

## Built from the Duskloom spec

This repository implements all 20 traceability requirements of **[maximusmaximus/duskloom](https://github.com/maximusmaximus/duskloom)** specification version **0.1.1**:

- Responsive layout across compact (phone), medium (tablet), expanded (desktop), and large viewports with W3C Design Tokens (`tokens/design-tokens.json`), light/dark/high-contrast themes, and WCAG 2.2 AA accessibility.
- The **"i" info rule** enforced by `src/registry/info.json` and unit tests (`100%` coverage).
- Privacy & cookie transparency matching `docs/privacy.md` (`dl_consent`, `dl_session`, `dl_pair`, and opt-in `dl_prefs`), verified automatically against runtime browser cookies.
- Static-WASM 1200×630 OG PNG rendering via `@cf-wasm/og` (`@cf-wasm/satori` + `@cf-wasm/resvg`).

## Inspired by

Emberloom borrows ideas, never code, from three open-source projects credited in the Duskloom specification:

| Repo | One word | What inspired it |
| --- | --- | --- |
| [cayden970207/nb3-pixel-character-craft](https://github.com/cayden970207/nb3-pixel-character-craft) | **Sprites** | Pose-driven pixel characters, grid extraction and auto-mirrored sprite sheets |
| [shino369/live2d-from-image](https://github.com/shino369/live2d-from-image) | **Puppets** | Turning one illustration into a layered, rigged avatar with motion checks |
| [earthtojake/swingverse](https://github.com/earthtojake/swingverse) | **Swinging** | A painted sunset city navigated with momentum rope swinging and checkpoints |

## Local Development & Verification

```sh
npm ci
npm run tokens
npm run build
npm run budget
npm run build:pages
npm run lint && npm run typecheck && npm run lint:docs
npm run test:unit -- --coverage
npm run test:e2e
```

To run the full app locally with Cloudflare Worker emulation (D1, R2, KV, Durable Objects):

```sh
npm run dev:worker
```

## Licence

[MIT](LICENSE)
