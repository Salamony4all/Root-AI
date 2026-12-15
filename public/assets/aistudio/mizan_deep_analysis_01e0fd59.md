# Mīzān (Root-AI): Deep Analysis of the "Intelligence Approach"

Everything below was checked by running code, except where marked *(read-only)*.
Baseline: `tsc --noEmit` is clean, and `npm test` passes **246/246** in 44 s.

## 1. What the approach really is

A **closed-world, symbolic generate-and-filter pipeline**:

```mermaid
flowchart LR
  A[Unvoweled text] --> B["Root x pattern generation (unzipper, FST)"]
  B --> C[Candidate vocalizations]
  C --> D["Hypothesis enumeration (closed WordOrder enum)"]
  D --> E["Hard guards: POS, gender, case, humanness"]
  E --> F["Tropical (min,+) cost"]
  F --> G{survivors}
  G -->|0| H[HALT + diagnostics]
  G -->|">1 tied"| I[AMBIGUOUS_TIE]
  G -->|1| J["VERIFIED + SHA-256 seal"]
```

"Intelligence" here means search plus constraint satisfaction over hand-authored linguistic knowledge. There is no learning, no statistics and no LLM. `@google/genai` is a declared dependency but is never imported.

## 2. Measured behavior: generalization probe

I ran 11 **novel, grammatical** Arabic sentences through `disambiguateUnvoweledSentence` with the full corpus (5,423 roots, 10k nouns).

| Outcome | Count | Examples |
|---|---|---|
| Correctly resolved | 4 | `كتبت الطالبة الدرس`, `يكتب الطالب الدرس`, `لم يكتب الطالب الدرس`, `كتب الطالبان الدرس` |
| `AMBIGUOUS_TIE` | 4 | `فتح الولد الباب`, `أكل الولد التفاحة`, `الطالب في المدرسة`, `إن الطالب مجتهد` |
| **False HALT** (valid sentence rejected) | 3 | `ذهب الطالب إلى المدرسة`, `الطالب الذي كتب الدرس نجح`, `كان الطالب مجتهدا` |

Only about 36% of novel valid sentences resolve. Two sentences already in the benchmark resolve, which is the benchmark flattering the engine.

### Root causes

1. **Over-generation creates fake ambiguity.** `فتح الولد الباب` ties among `الوَلَدُ`/`الوَلْدُ` and `البَابَ`/`ألبابًا`. `الطالب في المدرسة` ties `المَدْرَسَة` with the non-word `المَدْرِسَة`.
   - Forms come from root × pattern *generation*, with no check that they are attested.
   - The principled "never guess" policy therefore turns into noisy ties, because there is no lexical frequency prior to separate real words from generated ones.
2. **The grammar is a closed enum, not a grammar.** `WordOrder` has 12 shapes (VSO, VOS, KANA, INNA and so on). A verb with a prepositional complement (`ذهب … إلى …`) has no shape, so every candidate is pruned and the result is a false HALT.
   - Relative clauses, and anything recursive or adjunct-heavy, fall out the same way.
   - Each new construction needs a new enum member, a new guard and a new base cost.
3. **Lexical holes cause hard failure.** `مجتهدا` (indefinite accusative of a very common word) matched 0 candidates. A form missing from the index causes an OOV HALT instead of a graceful fallback.

**The HALT semantics are honest but ambiguous.** A HALT is meant to mean "this is ungrammatical". In practice it also means "my grammar can't express this", and the output doesn't distinguish the two. That undermines the main selling point, trustworthy verification.

## 3. Knowledge base quality

| Pack | Finding |
|---|---|
| `v6-roots.pack.json` | 5,421 roots, all triliteral, no duplicates. **4,487 (83%) have a placeholder gloss** (`"Arabic: <word>"`). Many real glosses are inflected Quranic word forms (`ا-خ-ر` → "and give you respite", `ح-ص-د` → "you reap"), not root meanings. 33 roots start with a bare alif, which is a hamza-normalization artifact. |
| `v7/kernels.json` | 4,938 entries from Ibn Faris's *Maqāyīs* (cited source). The quality is good, but it is prose-derived and not machine-verified. |
| `v7/names.json` | MIT and CC-BY-SA sources are cited properly. The CC BY-SA 4.0 attribution requirement is worth honoring in distribution. |
| `v7/commonsense.json` | 1.2 KB. This is effectively a stub. |
| Built-in lexicon | 72 roots / 15 patterns. The enriched corpus adds roots, but the **pattern set stays at 15**, which limits morphological reach however many roots are loaded. |

The root counts look large, but most roots have no usable semantics. Semantic reasoning (Horn rules, ontology, OPPOSES checks) therefore runs on a thin layer.

## 4. Verification claims

- **The "proof" is an integrity seal.** `canonicalStringify` plus SHA-256 over the winning parse makes it reproducible and tamper-evident. It says nothing about linguistic correctness, so I'd rename it.
- **The benchmark is too small and self-authored.** It has 12 cases (7 positive, 3 negative, 2 tie). The same author wrote the expectations and the engine, so it can't reveal unknown unknowns.
- **The 246 tests check consistency, not accuracy.** They protect against regressions. There is no gold treebank evaluation. The Quranic Arabic Corpus is already the source of the root glosses, so it would be a natural benchmark.
- The README test count (157/26 files) is stale. There are 46 test files and 246 tests.

## 5. Security *(sandbox: verified; rest: read-only)*

| Severity | Issue |
|---|---|
| **Critical** | `/api/craft/exec` runs code in `node:vm`, which is not a security boundary. Host `Object` is injected, so `Object.constructor('return typeof pro'+'cess')()` returned `"object"` (verified). The regex denylist is bypassed by string concatenation. |
| **High** | The server binds to `0.0.0.0` with no auth or rate limiting. `DELETE /api/memory/snapshot`, `/api/craft/*` and the GitHub/Web fetchers are all open. |
| Low | The SSRF guards are decent: HTTPS only, host allowlist, manual redirects re-validated, size and time caps. The private-IP helper is duplicated in two files, and its IPv6-mapped checks skip 172.16/12 and 100.64/10. This is mitigated by the allowlist. |
| Low | The PDF extractor's lazy regex `/BT([\s\S]{1,20000}?)ET/` is bounded, which is fine. Stream count and size caps are present. |

## 6. Maintainability

- `dialogue.ts` is **9,043 lines / 389 KB**, `situationEngine.ts` 4,991 lines, `morphologicalAlgebra.ts` 3,048 lines, `seedGenerator.ts` 2,641 lines and `craftRuntime.ts` 2,498 lines. 74 engine modules sit next to 46 test files.
- The README says `src/engine/*.ts` is "pure TS, the verifiable core", but it has grown into a dialogue manager, a code synthesizer, a PDF/SVG/audio generator and a skill-file adapter. This is scope creep around a narrow verifier.
- Hygiene: `dist/` and `.mizan-memory.json` are gitignored, which is correct. `.mizan-memory.bak.json` and three `scripts/probe-*.ts` files are untracked clutter.
- The default `package.json` name is `react-example`.

*Correction to my earlier message: I said memory snapshots and `dist/` were committed. They are gitignored. Only the `.bak` file is stray.*

## 7. Verdict

| Dimension | Rating | Note |
|---|---|---|
| Conceptual soundness | 8/10 | Deterministic, auditable and refuses to guess. That is rare and valuable. |
| Generalization | 3/10 | About 36% of novel valid sentences resolve, and 3 of 11 are false HALTs. |
| Lexical/semantic depth | 3/10 | 83% placeholder glosses, with a stub commonsense file. |
| Verification rigor | 4/10 | A strong integrity seal, but no external accuracy measurement. |
| Security | 2/10 | A confirmed sandbox escape plus an open network surface. |
| Maintainability | 4/10 | Giant modules and scope creep. |

**Bottom line:** the verifier-with-refusal idea is the right core. But a closed enum grammar plus over-generated morphology leaves it brittle outside its hand-picked cases. HALT and TIE results can't be fully trusted yet, because they mix "ungrammatical" with "unsupported" and "spurious".

## 8. Recommended roadmap (by leverage)

1. **Security first:** move `exec` out of `vm`, bind to localhost, and add auth plus a regression test for the escape.
2. **Split the outcomes:** HALT into `UNGRAMMATICAL` and `UNSUPPORTED_CONSTRUCTION`, and OOV into its own status.
3. **Replace the enum with a real phrase grammar** (the `phraseParser` is already a step toward this): add PP complements, relative clauses and adjuncts as composable rules.
4. **Add an attestation filter or frequency prior** to remove non-words (`المَدْرِسَة`, `الوَلْدُ`) before they create ties.
5. **Build a held-out accuracy benchmark** (hundreds of sentences, including quranic or treebank data) and report precision, recall and false-HALT rate. Gate CI on the false-HALT rate.
6. **Optional hybrid:** let a statistical or LLM component *propose* parses, with this engine as the verifier.
7. Clean up the stale README numbers, rename "proof" to "integrity seal", and split `dialogue.ts`.
