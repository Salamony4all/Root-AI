/**
 * Soil-on-demand: web attestation retrieval for unknown/wrong stems.
 * Evidence only, post-verification: returns attested vocalized forms
 * with source named, never marks anything VERIFIED. User verifies.
 * Fetcher injection for deterministic tests; live default hits
 * English Wiktionary (Arabic entries carry vocalized verb forms).
 */
export type StemFetcher = (lemma: string) => Promise<{ ok: boolean; extract?: string; sourceUrl?: string; error?: string }>;

export async function wiktionaryStemFetcher(lemma: string) {
  try {
    const r = await fetch(
      `https://en.wiktionary.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&titles=${encodeURIComponent(lemma)}`,
      { headers: { 'User-Agent': 'Mizan-RootAI/0.1 (research)' } },
    );
    const j = (await r.json()) as { query?: { pages?: Record<string, { extract?: string; title?: string }> } };
    const page = Object.values(j.query?.pages ?? {})[0];
    if (!page?.extract) return { ok: false, error: 'no extract' };
    return { ok: true, extract: page.extract, sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(page.title ?? lemma)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'fetch failed' };
  }
}

const DIACRITICS = /[\u064B-\u0652\u0670]/g;
export const skeleton = (s: string) => s.replace(DIACRITICS, '').replace(/[إأآ]/g, 'ا');

/** Extract vocalized Arabic forms from extract whose skeleton matches target or a prefix-variant of it. */
export function attestedFormsFromExtract(extract: string, bare: string): string[] {
  const forms = extract.match(/[\u0621-\u064A][\u0621-\u064A\u064B-\u0652\u0670]*/g) ?? [];
  const out = new Set<string>();
  for (const f of forms) {
    if (!/[\u064B-\u0652]/.test(f)) continue;
    const sk = skeleton(f);
    if (sk === skeleton(bare)) out.add(f);
    // imperfect prefix variant: يعلن attested, تعلن wanted -> same stem, swap prefix letter+vowel
    else if (sk.length === skeleton(bare).length && sk.slice(1) === skeleton(bare).slice(1)
      && 'يتنأ'.includes(sk[0]) && 'يتنأ'.includes(skeleton(bare)[0])) {
      const swapped = skeleton(bare)[0] + f.slice(1 + (f[1]?.match(DIACRITICS) ? 1 : 0));
      // prefix vowel: keep attested prefix vowel after new letter
      const prefixVowel = f[1]?.match(/[\u064B-\u0652]/) ? f[1] : '';
      out.add(skeleton(bare)[0] + prefixVowel + f.slice(1 + (prefixVowel ? 1 : 0)));
      void swapped;
    }
  }
  return [...out];
}

export interface StemEvidence {
  bare: string;
  attested: string[];
  sourceUrl: string | null;
  unresolved: boolean;
  note: string;
}

/** Lemma guess: strip imperfect prefix, try أ+stem and bare stem. Evidence only. */
export async function fetchStemEvidence(
  bare: string,
  fetcher: StemFetcher = wiktionaryStemFetcher,
): Promise<StemEvidence> {
  const lemmas = [...new Set([bare, 'أ' + bare.slice(1), bare.slice(1)])].filter((l) => l.length >= 3);
  for (const lemma of lemmas) {
    const doc = await fetcher(lemma);
    if (!doc.ok || !doc.extract) continue;
    const attested = attestedFormsFromExtract(doc.extract, bare);
    if (attested.length) {
      return {
        bare, attested, sourceUrl: doc.sourceUrl ?? null, unresolved: false,
        note: `Growth evidence (unverified, for your verification): ${attested.join('، ')} attested at ${doc.sourceUrl}`,
      };
    }
  }
  return { bare, attested: [], sourceUrl: null, unresolved: true, note: `No attested stem retrieved for ${bare}; unresolved.` };
}

export interface SoilCorrection {
  index: number;
  bare: string;
  before: string;
  after: string;
  sourceUrl: string | null;
}

export interface SoilCorrectedReading {
  /** Original beam status, unchanged: soil evidence cannot upgrade a verdict. */
  status: string;
  originalVocalization: string | null;
  /** Corrected reading, growth/unverified material for user verification. */
  correctedVocalization: string | null;
  corrections: SoilCorrection[];
  unresolved: string[];
  unverified: true;
  note: string;
}

const FINAL_VOWEL = /([\u064B-\u0652])$/;
const stemOf = (form: string) => form.replace(FINAL_VOWEL, '');
const finalVowelOf = (form: string) => form.match(FINAL_VOWEL)?.[1] ?? '';

/** Verb-shape guard: imperfect prefix, not definite, plausible length. */
function looksImperfectVerb(bare: string): boolean {
  return /^[يتنأ]/.test(bare) && !bare.startsWith('ال') && bare.length >= 4 && bare.length <= 8
    && !/(ة|ات|ون|ين)$/.test(bare);
}

/**
 * Post-verification stem correction. Evidence placement is weakest:
 * runs after the beam verdict, changes no status, marks output
 * growth/unverified, names source per correction, never VERIFIED.
 * Correction only when: skeleton matches exactly, POS-compatible,
 * exactly one distinct attested stem pattern, token not user-vocalized,
 * and attested stem differs from the reading's stem.
 */
export async function correctReadingWithSoil(
  reading: {
    status: string;
    originalInput: string;
    restoredVocalization?: string | null;
    growthVocalization?: string | null;
  },
  fetcher: StemFetcher = wiktionaryStemFetcher,
  opts: { applyToGrowth?: boolean; tokenPos?: (string | null)[] } = {},
): Promise<SoilCorrectedReading> {
  const base = reading.restoredVocalization
    ?? (opts.applyToGrowth ? reading.growthVocalization ?? null : null);
  const out: SoilCorrectedReading = {
    status: reading.status,
    originalVocalization: base,
    correctedVocalization: base,
    corrections: [],
    unresolved: [],
    unverified: true,
    note: 'Growth (unverified, for your verification): soil evidence only; verdict unchanged, never VERIFIED from web.',
  };
  if (!base) return out;
  const origTokens = reading.originalInput.trim().split(/\s+/);
  const readTokens = base.trim().split(/\s+/);
  if (origTokens.length !== readTokens.length) return out;

  for (let i = 0; i < readTokens.length; i++) {
    const orig = origTokens[i];
    if (/[\u064B-\u0652]/.test(orig)) continue; // user-vocalized: hard constraint, never override
    let bare = skeleton(orig);
    let proclitic = '';
    if (/^[وفبل]/.test(bare) && bare.length >= 5 && looksImperfectVerb(bare.slice(1))) {
      proclitic = bare[0];
      bare = bare.slice(1);
    }
    const pos = opts.tokenPos?.[i] ?? null;
    // Kind classification, ambiguity-gated: bare nominal/past shapes are
    // homographs (كتب noun/verb), so they require explicit tokenPos from
    // the winning parse. Definite ال nominal shape is unambiguous.
    const definiteNominal = bare.startsWith('ال') && bare.length >= 5;
    const kind: 'imperfect' | 'past' | 'nominal' | null =
      pos === 'V' ? (looksImperfectVerb(bare) ? 'imperfect' : 'past')
      : pos === 'N' || pos === 'ADJ' ? 'nominal'
      : pos ? null
      : looksImperfectVerb(bare) ? 'imperfect'
      : definiteNominal ? 'nominal'
      : null;
    if (!kind) continue;
    if (kind === 'imperfect' && !looksImperfectVerb(bare) && !/^[أإ]/.test(bare)) continue;

    // Nominal definite: fetch/attest the bare lemma (شركة, not الشركة);
    // the ال prefix of the reading is preserved untouched.
    const target = kind === 'nominal' && definiteNominal ? bare.slice(2) : bare;
    // Preserve hamza in fetch lemma (يبدأ page, not يبدا): skeleton
    // normalization أ->ا would land on the wrong conjugation table.
    let fetchBare = (proclitic ? orig.slice(1) : orig).replace(/[\u064B-\u0652\u0670]/g, '');
    if (kind === 'nominal' && definiteNominal) fetchBare = fetchBare.slice(2);
    const ev = await fetchStemEvidence(fetchBare, fetcher);
    // Skeleton + POS/shape guard per kind:
    // - imperfect: imperfect-prefix form only.
    // - past: fatha/sukun-final, no tanwin (noun كُتُبٌ excluded).
    // - nominal: tanwin-final or ة/ات-final attested form (verb fatha
    //   forms excluded); ending slot need not match (definite reading
    //   damma vs lemma tanwin), reading ending is preserved.
    const compatible = ev.attested.filter((f) => {
      if (skeleton(f) !== target) return false;
      const fin = finalVowelOf(f);
      if (kind === 'imperfect') return /^[يتنأ]/.test(skeleton(f));
      if (kind === 'past') return fin === '\u064E' || fin === '\u0652';
      return /[\u064B\u064C\u064D]$/.test(f) || /(ة|ات)$/.test(skeleton(f));
    });
    const stems = [...new Set(compatible.map(stemOf))];
    if (!stems.length) { out.unresolved.push(bare); continue; }
    const readBare = proclitic ? readTokens[i].slice(1 + (readTokens[i][1]?.match(/[\u064B-\u0652]/) ? 1 : 0)) : readTokens[i];
    if (skeleton(readBare) !== bare) continue; // token alignment guard
    // Reading stem: for definite nominal, strip ال(+shadda) prefix chars.
    const readStemFull = stemOf(readBare);
    const readStem = kind === 'nominal' && definiteNominal
      ? readStemFull.replace(/^ال\u0652?/, '')
      : readStemFull;
    if (skeleton(readStem) !== target) continue;
    if (kind === 'imperfect' && /[\u064B\u064C\u064D]$/.test(readBare)) continue;
    // Already an attested stem (primary or variant): never override.
    // Sun-letter shadda after ال (الشَّرِكَة) is article assimilation,
    // not stem: compare shadda-insensitively on first stem letter.
    const normStem = (s: string) => s.replace(/^(.[\u064B-\u0650]?)\u0651/, '$1');
    // Imperfect: primary stem wins over attested variant (prior measured
    // behaviour). Nominal/past: any attested variant protects reading.
    if (kind === 'imperfect'
      ? normStem(stems[0]) === normStem(readStem)
      : stems.some((s) => normStem(s) === normStem(readStem))) continue;
    const firstEnding = finalVowelOf(compatible[0]);
    const readEnding = finalVowelOf(readBare);
    if (kind === 'imperfect') {
      // Mood-slot guard: first attested form must occupy same ending
      // slot; past-first pages (تضيق/تقرر) are skipped, not corrected.
      if (firstEnding && readEnding && firstEnding !== readEnding) continue;
      // Indicative slot only (damma), plus dual ـانِ.
      if (readEnding !== '\u064F' && !(bare.endsWith('ان') && readEnding === '\u0650')) continue;
    } else if (kind === 'past') {
      // Past slot only: fatha (3ms) or sukun (كتبتْ). First attested
      // form must share the slot, else page order is not past-first.
      if (readEnding !== '\u064E' && readEnding !== '\u0652') continue;
      if (firstEnding !== readEnding) continue;
    } else {
      // Nominal slot: case vowel/tanwin ending preserved as-is.
      if (!/[\u064B-\u0650]$/.test(readBare)) continue;
    }
    stems.splice(1);
    const ending = readEnding || finalVowelOf(compatible[0]);
    const prefix = kind === 'nominal' && definiteNominal
      ? readStemFull.slice(0, readStemFull.length - readStem.length)
      : '';
    const attestedStem = prefix && /^.[\u064B-\u0650]?\u0651/.test(readStem) && !/^.[\u064B-\u0650]?\u0651/.test(stems[0])
      ? stems[0].replace(/^(.[\u064B-\u0650]?)/, '$1\u0651')
      : stems[0];
    const correctedStem = prefix + attestedStem + ending;
    const after = proclitic
      ? readTokens[i].slice(0, 1 + (readTokens[i][1]?.match(/[\u064B-\u0652]/) ? 1 : 0)) + correctedStem
      : correctedStem;
    out.corrections.push({ index: i, bare, before: readTokens[i], after, sourceUrl: ev.sourceUrl });
    readTokens[i] = after;
  }
  out.correctedVocalization = readTokens.join(' ');
  if (out.corrections.length) {
    out.note += ' Corrections: ' + out.corrections
      .map((c) => `${c.before} -> ${c.after} (${c.sourceUrl})`).join('; ');
  }
  return out;
}

/**
 * Pack-soil stem correction: same weakest placement as web soil —
 * post-verification only, verdict unchanged, output growth/unverified,
 * source named (shipped attestation pack). Attestation never enters
 * search cost or candidate generation (search-prior ablation was
 * rejected: sealed DIS fell). Correction only when the pack attests
 * exactly ONE distinct stem for the bare skeleton, the reading's stem
 * is not itself attested, skeleton/POS-shape match, token not
 * user-vocalized. Definite nominals and indicative imperfects only —
 * the shapes measured safe; bare homographs are never touched.
 */
export function correctReadingWithPack(
  reading: {
    status: string;
    originalInput: string;
    restoredVocalization?: string | null;
    growthVocalization?: string | null;
  },
  attestationByBare: Map<string, string[]>,
  opts: { applyToGrowth?: boolean } = {},
): SoilCorrectedReading {
  const base = reading.restoredVocalization
    ?? (opts.applyToGrowth ? reading.growthVocalization ?? null : null);
  const out: SoilCorrectedReading = {
    status: reading.status,
    originalVocalization: base,
    correctedVocalization: base,
    corrections: [],
    unresolved: [],
    unverified: true,
    note: 'Growth (unverified, for your verification): attestation-pack evidence only; verdict unchanged, never VERIFIED from soil.',
  };
  if (!base) return out;
  const origTokens = reading.originalInput.trim().split(/\s+/);
  const readTokens = base.trim().split(/\s+/);
  if (origTokens.length !== readTokens.length) return out;
  const normStem = (s: string) => stemOf(s).replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي');

  for (let i = 0; i < readTokens.length; i++) {
    const orig = origTokens[i];
    if (/[\u064B-\u0652]/.test(orig)) continue;
    let bare = skeleton(orig);
    let proclitic = '';
    if (/^[وفبل]/.test(bare) && bare.length >= 5 && looksImperfectVerb(bare.slice(1))) {
      proclitic = bare[0];
      bare = bare.slice(1);
    }
    const definiteNominal = bare.startsWith('ال') && bare.length >= 5;
    const kind: 'imperfect' | 'nominal' | null =
      looksImperfectVerb(bare) ? 'imperfect' : definiteNominal ? 'nominal' : null;
    if (!kind) continue;
    const target = kind === 'nominal' ? bare.slice(2) : bare;
    const att = attestationByBare.get(target) ?? [];
    const compatible = att.filter((f) =>
      skeleton(f) === target && (kind === 'imperfect'
        ? /^[يتنأ]/.test(skeleton(f))
        : /[\u064B\u064C\u064D]$/.test(f) || /(ة|ات)$/.test(skeleton(f))));
    const stems = [...new Set(compatible.map(normStem))];
    if (stems.length !== 1) continue;
    const readBare = proclitic
      ? readTokens[i].slice(1 + (readTokens[i][1]?.match(/[\u064B-\u0652]/) ? 1 : 0))
      : readTokens[i];
    if (skeleton(readBare) !== bare) continue;
    const readStem = normStem(readBare);
    const attStemFull = kind === 'nominal' ? `ال${stems[0]}` : stems[0];
    if (readStem === attStemFull) continue;
    // Reading stem already attested in any variant: protect it.
    // Sun-letter shadda after ال is article assimilation, not stem.
    const desun = (x: string) => x.replace(/^(الْ?)([ً-ٓ]?)ّ/, '$1$2').replace(/^(.)([ً-ٓ]?)ّ/, '$1$2');
    if (att.some((f) => desun(normStem(f)) === desun(readStem) || desun(normStem(`ال${f}`)) === desun(readStem))) continue;
    const ending = finalVowelOf(readBare);
    if (kind === 'imperfect' && ending !== '\u064F' && !(bare.endsWith('ان') && ending === '\u0650')) continue;
    if (kind === 'nominal' && !/[\u064B-\u0650]$/.test(readBare)) continue;
    let corrected = attStemFull + ending;
    if (kind === 'nominal') {
      const artPrefix = readBare.match(/^الْ?/)?.[0] ?? 'ال';
      let stemPart = stems[0];
      const readStemPart = stemOf(readBare).replace(/^الْ?/, '');
      if (/^.[ً-ٓ]?ّ/.test(readStemPart) && !/^.[ً-ٓ]?ّ/.test(stemPart)) {
        stemPart = stemPart.replace(/^(.[ً-ٓ]?)/, '$1ّ');
      }
      corrected = artPrefix + stemPart + ending;
    }
    const after = proclitic
      ? readTokens[i].slice(0, 1 + (readTokens[i][1]?.match(/[\u064B-\u0652]/) ? 1 : 0)) + corrected
      : corrected;
    if (after === readTokens[i]) continue;
    out.corrections.push({ index: i, bare, before: readTokens[i], after, sourceUrl: null });
    readTokens[i] = after;
  }
  out.correctedVocalization = readTokens.join(' ');
  if (out.corrections.length) {
    out.note += ' Corrections (attestation pack): ' + out.corrections
      .map((c) => `${c.before} -> ${c.after}`).join('; ');
  }
  return out;
}
