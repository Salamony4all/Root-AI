# Mīzān — Arabic Syntactic Verification Engine

A deterministic, zero-LLM engine for Classical Arabic: it takes unvocalized text,
proposes root-and-pattern analyses, disambiguates them with a tropical-semiring
beam plus agreement rules, halts with diagnostics when a sentence has no valid
parse, and seals the result with SHA-256 proofs. Around that core it adds
rule-based inference (Horn clauses), web grounding through an allow-listed proxy,
GitHub file ingestion, and a "Craft" surface that synthesizes PDFs, SVGs and audio.

This is a prototype/demo. The built-in lexicon is small — **72 roots, 15 patterns,
7 preset sentences** — and there is no semantic LLM anywhere in the code path.

## Quick start

Requires Node 20.19+ / 22.12+ (tested on Node 26.7.0).

```bash
npm install
npm run dev          # http://localhost:3000 (Vite + API in one process)
```

To serve the production build instead:

```bash
npm run build
NODE_ENV=production npm start     # Windows PowerShell: $env:NODE_ENV="production"; npm start
```

`npm run dev` and `npm start` both run `server.ts`, which exposes the HTTP API
and serves the UI (Vite dev middleware when `NODE_ENV !== 'production'`, the
`dist/` folder otherwise).

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | `tsx server.ts` — API + Vite dev middleware on `:3000` |
| `npm start` | `node server.ts` — same server, serves `dist/` only with `NODE_ENV=production` |
| `npm run build` | `vite build` → `dist/` |
| `npm run preview` | `vite preview` |
| `npm run lint` | `tsc --noEmit` |
| `npm test` | every `src/**/*.test.ts` through `node:test` + `tsx` (see below) |
| `npm run clean` | removes `dist/` and `server.js` |

## Testing

```bash
npm test
```

Runs all 26 test files (157 tests) with the built-in `node:test` runner and the
`tsx` loader, via `scripts/run-tests.mjs`. The runner enumerates the files itself
so it works the same on Windows (`cmd.exe` does not expand globs) and POSIX, and
runs serially because the 500-root performance gate is load-sensitive (parallel
workers push the heavy sentence past its budget). Full suite: ~1.5-2 min.

`npm run lint` type-checks the whole project; currently clean.

One assertion pair is a performance gate: *Bottleneck 3* and stress test ST-04
require a warm 500-root beam parse under 20 ms for the heavy sentence
(`كتب الطلاب الدروس`, ~11-15 ms measured here) and under 10 ms for the light one
(`الكتب جديدة`, ~5 ms). The headroom keeps the gate able to catch O(n²)
regressions without failing on absolute cost; the 500-root build and scale
assertions remain the real scaling checks.

## What the engine does

- **Morphology** — root/pattern unzipper, FST plural templates (including diptotes),
  diacritic and tashkeel normalization, maqsur taqdīrī, clitics, unvocalized beam search.
- **Verification** — tropical-semiring ambiguity beam; emits `AMBIGUOUS_TIE` rather
  than guessing; verb–subject gender/number agreement resolves VSO/VOS; a sentence
  with zero surviving parses halts with exact diagnostics.
- **Proofs** — canonical JSON (sorted keys, UTF-8 preserved), SHA-256 sealer,
  in-memory proof cache, per-paragraph Merkle root.
- **Reasoning** — Horn rules with activation checks, ontology gatekeeper that rejects
  cyclic `ENTAILS` chains and `OPPOSES` contradictions, swappable domain packs
  (general, contracts, engineering/BOQ), quantifiers/temporal operators, multi-clause
  scope, and a dialogue/discourse layer.
- **Grounding** — Web SOT proxy over Wikipedia (AR/EN), Wikidata, the Wikimedia API
  and REST Countries, with host allow-listing, URL validation, 8 s timeout and a
  256 KB response cap. A separate GitHub connector validates owner/ref/path before fetching.
- **Craft** — PDF inflation, sandboxed JavaScript execution, MCP-style RPC,
  SVG/PDF/WAV synthesis, and raster-to-SVG parsing (Tesseract.js plus a small built-in OCR path).
- **UI** — chat with a reasoning trace, plus Coverage Lab, Frontier Lab, Code Studio,
  Chat Tools, Reasoning Memory, Root Unzipper, Sentence Verifier, UX Bridge,
  Fluent NLG, Tests KB, Dynamic Horn, Inductive Miner and pipeline-stage views.

## Layout

```
server.ts                 Express app: API routes, Vite/static serving, guards
src/engine/*.ts           pure TS logic (no framework imports) — the verifiable core
src/components/*.tsx      React UI and tabs
src/server/*              HTTP-level guards and the isolated JS sandbox
scripts/run-tests.mjs     cross-platform test runner
public/assets/aistudio/    screenshots/assets used by the UI
```

Engine modules worth reading first: `lexicon.ts` (data), `unzipper.ts`,
`morphology.ts`, `verifier.ts`, `proof.ts`, `generalReasoner.ts`,
`ruleCompiler.ts`, `arabicOntology.ts`, `webSot.ts`, `githubConnector.ts`,
`craftRuntime.ts`.

## HTTP API

| Route | Purpose |
| --- | --- |
| `GET/POST/DELETE /api/memory/snapshot` | durable reasoning snapshot (browser + server) |
| `POST /api/craft/inflate-pdf` | extract text from an uploaded/compressed PDF |
| `POST /api/craft/exec`, `/api/craft/rpc` | sandboxed execution and MCP-style calls |
| `GET /api/web-sot/sources` | list allow-listed sources |
| `GET/POST /api/web-sot/lookup`, `/api/web-sot/fetch` | grounded lookups and fetches |
| `POST /api/github/connect`, `/api/github/fetch-file` | GitHub repo/file ingestion with guards |

## Bulk root packs

`validateAndImportBulkRootPack` accepts JSON with
`"format": "mizan-bulk-root-pack-v2"` and a `roots` array
(`root`, `class`, `bitmask10`, `gloss`, `human`, `ontologyLinks`). The gatekeeper
rejects cyclic entailment chains and closure contradictions, so a bad pack cannot
silently poison the index. The repo ships no corpus; the built-in lexicon is the
72-root demo set.

## v6 ROM (roots)

`tools/copy-v6-rom.mjs` copies the root half of the v6 Rosetta stone into a
Mīzān bulk pack, `public/data/v6-roots.pack.json` (5,421 roots, ~316 KB),
in the `mizan-bulk-root-pack-v2` format: hyphenated radicals, a 10-bit
Form I–X mask built from the forms the stone attests, and an English gloss
where the stone has one (otherwise the Arabic lemma).

```bash
node tools/copy-v6-rom.mjs   # needs ../General Reasoning v6; args override in/out
```

Load it in the app: **Tests & KB → Roots → "Load v6 ROM (5,421 roots)"**. It
goes through the same gatekeeper (cycles/contradictions rejected) and reindexes.
Measured: +5,350 roots, 71 duplicates, 5,422 total, 176,960 O(1) skeletons,
~2.6 s to build.

`src/engine/romImport.test.ts` covers the pack (validity, merge counts, every
root triliteral with a plausible mask, bitmask reflects attested forms).

Not ported: the 48,267 nouns (the pack schema is roots + ontology links, and
noun entries are surface-keyed with no English gloss) and the SinaLab dialect
bridge (see Known limitations). Tradeoff: more roots means more competing
analyses — `فتح الباب` now halts as `AMBIGUOUS_TIE` (verbal noun vs verb)
instead of halting, and some sentences still halt. Seed-first/expand-on-unknown
is the natural next step.

## Seed-first rollout with the v6 ROM

The app runs each turn on the 72-root seed first. If the seed hard-halts (a tie is
not a halt), it loads `public/data/v6-roots.pack.json` once through the gatekeeper,
merges it, and re-runs on the extended corpus. Ties are never resolved by
expansion — refusing to guess is the correct behavior. `src/engine/rollout.ts`
implements the rule; `App.tsx` caches the load.

- `كتب الطلاب الدروس` → seed, VERIFIED, no ROM load.
- `فتح الباب` → seed HALT → ROM → `AMBIGUOUS_TIE` (verbal noun vs verb), refusing to guess.
- `كتب خالد الدرس` → seed HALT (unknown proper noun) → ROM → VERIFIED
  "Khalid wrote the lesson", 629 readings pruned.

Cost: the first escalation fetches 316 KB and rebuilds the index (~2.6 s); later
turns use the extended corpus. Reset (72) returns to seed-only.

## Integrity guard

The unvoweled beam refuses a restoration that puts a vowel on the definite
article's alef (`اُلْمَاءَ` instead of `الْمَاءَ`): it returns HALT, and the
pipeline never commits that surface. This is covered by
`src/engine/malformedArticle.test.ts` (halt, valid disambiguation, genuine tie).

## Known limitations

- 72-root demo lexicon only; grow it with bulk packs, not by editing `lexicon.ts`.
- No license file and no README before this one — add a license before publishing.
- `dist` builds to a single ~1.4 MB JS chunk (no code splitting); Vite warns above 500 kB.
- `metadata.json` advertises a server-side Gemini capability and `@google/genai` is
  still a dependency, but nothing in the code calls it. Treat both as leftovers.
- The unvoweled beam and `verifySentence` can disagree on one input (`شرب الطالب
  الماء`: beam DISAMBIGUATED with a malformed reading, verifier HALT). The chat
  follows the beam; aligning them before any commitment is the next integrity task.