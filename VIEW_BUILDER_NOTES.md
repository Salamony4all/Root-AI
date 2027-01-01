# View Builder Handoff & Bottleneck Notes

Notes from building and browser-verifying Mīzān's Arabic Algebraic Fluent Text Engine (`src/engine/algebraicTextGenerator.ts`, `src/components/AlgebraicTextPanel.tsx`, `src/components/VerifierPacketCard.tsx`) to help the custom view builder avoid bottlenecks and preserve engine contracts.

## 1. BiDi (RTL / LTR) Bottlenecks Observed & Fixes
- **Avoid nested RTL/LTR parentheses:** Mixing Arabic vocalized tokens and English glosses inside parenthesized strings causes mirrored/flipped brackets. Render Arabic and English as sibling elements (`inline-flex items-baseline gap-1.5`) with explicit `dir="rtl" lang="ar"` strictly on the Arabic node.
- **Trailing periods in mixed Arabic + English sentences:** In proposition-graph turns where Arabic verbs govern English entities (e.g., `يُسَبِّبُ sunlight evaporation.`), `isolateLatinInRtl` currently captures trailing periods inside the LTR isolate (`\u2066evaporation.\u2069`). Keep sentence-final punctuation outside LTR isolates so RTL line endings align cleanly.
- **Arabic diacritic clipping:** All generated Arabic prose is fully vocalized (shadda, tanwīn, case endings). Keep `font-arabic` with generous line height (`leading-loose`, `>= 1.9`) and avoid `overflow-hidden` tight vertical clipping on text blocks.

## 2. UX Bottleneck: Duplicate Prose vs. In-Place Register Switching
- Right now, `packet.prose` renders the default Balagha register as the chat message body while `<AlgebraicTextPanel />` (the 5 Balagha registers: `Neutral`, `Emphatic`, `Restrictive`, `Causal`, `Participial` + `العربية` / `English` / `Bilingual` toggle) sits inside the collapsed `"How this was grown"` disclosure.
- **Suggested view improvement:** Lift the register & language controls directly onto the assistant message header/footer so switching registers updates the primary message body in place, leaving `"How this was grown"` purely for derivations (`fstGenerate` roles, `fasahaScore`, `rhetoricMarkers`, `family`, `soilAtoms`, and `partialProof`).

## 3. Non-Negotiable Product & Honesty Contracts
- **Strict text-only scope:** Algebraic expressiveness is strictly **fluent text generation** (Arabic Root × Wazn + Nahw + Balagha → Arabic/English/Bilingual prose). Do **not** introduce voice, microphone, dictation, or TTS/audio controls.
- **`verified: false` visual honesty:** `VerifierPacket.verified` and `AlgebraicTextBundle.verified` are structurally `false` (`you are the verifier`). Never style algebraic prose, morphological family growth, or web-soil atoms with green "verified" badges—reserve verified styling strictly for live `tsc` + `node:test` execution (`liveVerify.verified === true`).
- **Keep pure algebraic data contracts intact:**
  - `VerifierPacket.algebraicText?: AlgebraicTextBundle | null` (`src/engine/verifierLoop.ts`)
  - `bundle.registers` (`neutral | emphatic | restrictive | causal | participial`), each providing `{ arabicText, englishText, fasahaScore, rhetoricMarkers }`
  - `bundle.derivations` (deduplicated live FST steps: `{ operator, form, root, surfaceAr, roleEn, phonologyRules }`)
  - `parseAlgebraicTextRequest(input)` (`src/engine/algebraicTextGenerator.ts`) triggers algebraic prose routing in `src/App.tsx` and `src/engine/dialogue.ts`.

## 4. Mobile & Responsive Guardrails (`390px`)
- Allow `flex-wrap` on the 5-tab Balagha register bar, language switcher, derivation chips, and `"Seed next growth"` choice pills so `scrollWidth === innerWidth` with zero horizontal scroll on narrow mobile viewports.
- Long provenance lines (`Soil atoms` / `Schema` IDs) can contain continuous slash-delimited tokens (`SCHEMA-...`); apply `break-words` / `break-all` on monospace metadata containers inside narrow cards.
