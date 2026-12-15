# Mīzān — Cross-Lingual Mathematical Spec Engine

A deterministic, zero-LLM reasoning engine that uses **Classical Arabic root-pattern algebra as an internal mathematical specification processor** (not as a forced representational UI language). English, Arabic, and mixed-language inputs compile into a canonical triliteral root-and-pattern intermediate representation (IR), pass through a tropical-semiring beam plus syntactic/ontological guards, halt with calibrated diagnostics when no valid parse exists, and seal every answer with a deterministic SHA-256 proof—while responding in the user's language.

## Quick start

Requires Node 20.19+ / 22.12+.

```bash
npm install
npm run dev          # http://localhost:3000 (Vite + API in one process)
```

To serve the production build instead:

```bash
npm run build
NODE_ENV=production npm start
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | `tsx server.ts` — API + Vite dev middleware on `:3000` |
| `npm start` | `node server.ts` — serves `dist/` when `NODE_ENV=production` |
| `npm run build` | `vite build` → code-split chunks in `dist/` |
| `npm run preview` | `vite preview` |
| `npm run lint` | `tsc --noEmit` |
| `npm test` | runs all `src/**/*.test.ts` serially through `node:test` + `tsx` |
| `npm run clean` | removes `dist/` and `server.js` |

## Core Architecture

- **Cross-Lingual Mathematical Spec Core (`crossLingual.ts`, `lexicon.ts`, `dictionary.ts`, `fstMorphology.ts`)** — Arabic triliteral roots, morphological forms (I–X), case, and agreement act as the internal algebraic IR. Surface UI responses match the user's language while the expandable **Arabic Spec Core** trace preserves the canonical root derivation and SHA-256 proof across page reloads.
- **Verification & Pre-Commit Alignment (`verifier.ts`, `phraseParser.ts`, `unvoweledBeam.ts`)** — Tropical-semiring ambiguity beam + bottom-up phrase grammar aligned before commitment (`alignBeamAndVerifierBeforeCommit`), refusing malformed definite-article vocalizations (`اُلْ`/`أِلْ`) and emitting `AMBIGUOUS_TIE`, `UNGRAMMATICAL`, `UNSUPPORTED_CONSTRUCTION`, or `OOV_LEXICON` rather than guessing.
- **Reasoning & Persistence (`generalReasoner.ts`, `arabicOntology.ts`, `situationEngine.ts`, `memoryPersistence.ts`)** — Horn-clause inference, cycle/contradiction ontology gatekeeper, quantitative/temporal constraints, and compact SHA-256-sealed snapshots persisted in IndexedDB, `localStorage`, and per-session server checkpoints.
- **Grounding & Craft (`webSotService.ts`, `githubService.ts`, `craftSandbox.ts`, `craftRuntime.ts`)** — Allow-listed Wikipedia/Wikidata/GitHub proxies with IPv4/IPv6 SSRF guards, zero-`node:vm` AST-interpreted JS sandbox, PDF stream inflation, and lazy-loaded OCR/synthesis tools.
- **UI (`MinimalChatView.tsx`, `MinimalHeader.tsx`, lazy-loaded `TestsKbDrawer.tsx`)** — Single cross-lingual chat workspace with on-demand `Tests`, `Knowledge`, `Skills`, and `Roots` drawer (suites run on click so opening the drawer never blocks the main thread).

## Layout

```text
server.ts                 Express HTTP entry point: auth/rate limits, routes, Vite/static serving
src/server/*              API security guards, per-session snapshot store, Web SOT & GitHub services, AST JS sandbox
src/engine/*.ts           Pure TypeScript symbolic core, cross-lingual layer, reasoner, and test suites
src/components/*.tsx      React chat interface, trace disclosures, artifact cards, and lazy Tests & KB drawer
public/data/*             Optional v6/v7 root, noun, and commonsense packs (idle-loaded / seed-first escalation)
```

## HTTP API & Security

The Express server binds to `127.0.0.1` by default (`MIZAN_BIND_HOST` env-overridable). State-changing, execution, lookup, and proxy routes require same-origin validation, per-route rate limiting, and either an HMAC-signed `HttpOnly` session cookie (`mizan_sid`) paired with `X-Mizan-Token` (minted via `/api/session`) or a configured `MIZAN_API_TOKEN` bearer token.

| Route | Purpose |
| --- | --- |
| `GET /api/session` | Mint `HttpOnly` session cookie (`SameSite=None; Secure; Partitioned` over HTTPS) and `X-Mizan-Token` |
| `GET/POST/DELETE /api/memory/snapshot` | Per-session isolated durable snapshot stored under `.mizan-sessions/` |
| `POST /api/craft/inflate-pdf` | Decompression-safe FlateDecode PDF text extraction |
| `POST /api/craft/exec`, `/api/craft/rpc` | Zero-`node:vm` AST-interpreted JS subset sandbox and MCP JSON-RPC bridge |
| `GET /api/web-sot/sources` | List allow-listed Web SOT hosts |
| `GET /api/web-sot/lookup`, `POST /api/web-sot/fetch` | Authenticated, rate-limited allow-listed Web SOT lookups and fetches |
| `POST /api/github/connect`, `/api/github/fetch-file` | Authenticated allow-listed GitHub repository/file ingestion |

## Seed-First Lexicon & v6 ROM

The engine initializes from the curated seed + dictionary-enriched lexicon (165 roots), defers optional 10k common-noun enrichment (`public/data/v6-nouns-10k.pack.json`) to browser idle, and escalates once to the 5,421-root v6 ROM (`public/data/v6-roots.pack.json`) only when the seed hard-halts on an unknown root (never to break an `AMBIGUOUS_TIE`).