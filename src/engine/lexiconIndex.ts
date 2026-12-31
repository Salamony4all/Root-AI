import {
  ArabicOntologyPack,
  CrossRootVerbBridge,
  DEFAULT_ARABIC_ONTOLOGY,
  isVocalizedStemCompatible,
  NominalSubsumptionEdge,
  normalizeBareNominal,
} from './arabicOntology';
import {
  computeCorpusSignature,
  DEFAULT_LEXICON,
  extractRadicals,
    GrammaticalCase,
    LexiconCorpus,
  ProperNounEntry,
  RootEntry,
  stripDiacritics,
} from './lexicon';
import {
  clearMorphIndexCache,
  CorpusMorphIndex,
  getOrBuildMorphIndex,
  normalizeSkeleton,
  splitRootRadicals,
} from './morphology';
import { classifyRoot, RootClass, VerbFormId } from './phonology';
import {
  encodeFormsBitmask,
  getRootBitmask,
  registerDynamicRootBitmask,
} from './rootMatrix';
import {
  clearClassicPatternIndexCache,
  getOrBuildClassicPatternIndex,
} from './unzipper';

export interface CorpusInvertedIndex {
  signature: string;
  /** O(1) consonant-skeleton -> RootEntry[] map (e.g. "كتب" -> [ك-ت-ب]) */
  rootBySkeleton: Map<string, RootEntry[]>;
  /** O(1) bare consonant-skeleton -> ProperNounEntry[] map (e.g. "موسى" -> [مُوسَى]) */
  properBySkeleton: Map<string, ProperNounEntry[]>;
  /** Precompiled O(1) 10-bit Form I–X bitmask lookup per root */
  bitmaskByRoot: Map<string, number>;
  /** Precomputed O(1) root-level humanness hint */
  humanByRoot: Map<string, boolean>;
  /** Precompiled O(1) FST verb + nominal stem inverted index */
  morphIndex: CorpusMorphIndex;
  /** O(1) bare nominal stem -> vocalized attested surfaces in corpus.proper_nouns */
  attestedVocalizedByBare: Map<string, string[]>;
  /** Vocalized stems from category 'attested' pack: tie-breaking evidence only, never candidate generation or search cost. */
  attestationByBare: Map<string, string[]>;
  attestedVerbByBare: Map<string, string[]>;
  /** O(1) set of roots imported via bulk packs (used for subtle lexical-tier tie-breaking) */
  bulkRoots: Set<string>;
  indexedRootCount: number;
  indexedVerbSkeletons: number;
  indexedNounSkeletons: number;
  totalIndexedSkeletons: number;
  buildMs: number;
}

export interface BulkOntologyLinkSpec {
  kind: 'ENTAILS' | 'OPPOSES' | 'IS_A';
  target: string;
  targetGloss?: string;
  label?: string;
}

export interface BulkRootPackEntry {
  root: string;
  class?: RootClass;
  bitmask10?: number;
  gloss: string;
  human?: boolean;
  verb_class?: 'fa3ala' | 'fa3ila';
  jussive_vowel?: 'kasra' | 'damma' | 'fatha';
  ontologyLinks?: BulkOntologyLinkSpec[];
}

export interface BulkRootPackPayload {
  format: 'mizan-bulk-root-pack-v2';
  name: string;
  count: number;
  roots: BulkRootPackEntry[];
}

export interface BulkPackImportResult {
  valid: boolean;
  addedRoots: number;
  skippedRoots: number;
  addedOntologyLinks: number;
  corpus?: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  indexStats?: {
    indexedRootCount: number;
    totalIndexedSkeletons: number;
    buildMs: number;
  };
  errors: string[];
}

let cachedLexiconIndex: CorpusInvertedIndex | null = null;

/**
 * Builds or retrieves the cached O(1) Consonant-Skeleton Inverted Index
 * + precompiled 10-bit bitmask table for the active corpus.
 */
export function getOrBuildLexiconIndex(corpus: LexiconCorpus): CorpusInvertedIndex {
  const sig = computeCorpusSignature(corpus);
  if (cachedLexiconIndex && cachedLexiconIndex.signature === sig) {
    return cachedLexiconIndex;
  }

  const t0 = performance.now();
  const rootBySkeleton = new Map<string, RootEntry[]>();
  const properBySkeleton = new Map<string, ProperNounEntry[]>();
  const bitmaskByRoot = new Map<string, number>();
  const humanByRoot = new Map<string, boolean>();
  const bulkRoots = new Set<string>();

  for (const rootEntry of corpus.roots) {
    const radicals = splitRootRadicals(rootEntry.root);
    if (!radicals) continue;
    const skel = normalizeSkeleton(radicals.join(''));
    const existing = rootBySkeleton.get(skel);
    if (existing) {
      if (!existing.some((r) => r.root === rootEntry.root)) {
        existing.push(rootEntry);
      }
    } else {
      rootBySkeleton.set(skel, [rootEntry]);
    }

    const mask = getRootBitmask(rootEntry.root, rootEntry.bitmask10);
    bitmaskByRoot.set(rootEntry.root, mask);
    if (typeof rootEntry.bitmask10 === 'number') {
      registerDynamicRootBitmask(rootEntry.root, rootEntry.bitmask10);
    }
    humanByRoot.set(rootEntry.root, Boolean(rootEntry.human));
    if (rootEntry.isBulkImported) {
      bulkRoots.add(rootEntry.root);
    }
  }

  const attestedVocalizedByBare = new Map<string, string[]>();
  const attestationByBare = new Map<string, string[]>();
  const attestedVerbByBare = new Map<string, string[]>();
  const SHORT_VOWEL_RE = /[\u064E-\u0650\u0652]/;
  for (const pn of corpus.proper_nouns) {
    if (pn.category !== 'attested' && pn.category !== 'attested-verb') {
      const skel = normalizeSkeleton(pn.surface);
      const list = properBySkeleton.get(skel) ?? [];
      list.push(pn);
      properBySkeleton.set(skel, list);
    }

    if (SHORT_VOWEL_RE.test(pn.surface)) {
      const bareKey = normalizeBareNominal(pn.surface);
      if (bareKey) {
        const target = pn.category === 'attested-verb' ? attestedVerbByBare : pn.category === 'attested' ? attestationByBare : attestedVocalizedByBare;
        if (pn.category === 'attested-verb') { const ev = attestationByBare.get(bareKey) ?? []; if (!ev.includes(pn.surface)) { ev.push(pn.surface); attestationByBare.set(bareKey, ev); } }
        const attested = target.get(bareKey) ?? [];
        if (!attested.includes(pn.surface)) {
          attested.push(pn.surface);
          target.set(bareKey, attested);
        }
      }
    }
  }

  const morphIndex = getOrBuildMorphIndex(corpus);
  getOrBuildClassicPatternIndex(corpus);
  const buildMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));

  cachedLexiconIndex = {
    signature: sig,
    rootBySkeleton,
    properBySkeleton,
    bitmaskByRoot,
    humanByRoot,
    morphIndex,
    attestedVocalizedByBare,
    attestationByBare,
    attestedVerbByBare,
    bulkRoots,
    indexedRootCount: corpus.roots.length,
    indexedVerbSkeletons: morphIndex.verbMap.size,
    indexedNounSkeletons: morphIndex.nounStemMap.size,
    totalIndexedSkeletons:
      morphIndex.verbMap.size + morphIndex.nounStemMap.size + rootBySkeleton.size,
    buildMs,
  };

  return cachedLexiconIndex;
}

/**
 * Returns true if the vocalized nominal surface matches a vocalized attested lemma
 * in `corpus.proper_nouns` (O(1) bucket lookup + internal diacritic check).
 */
export function isSurfaceVocalizedAttested(
  surface: string,
  index: CorpusInvertedIndex,
  evidenceOnly = false
): boolean {
  const attestedMap = evidenceOnly ? index.attestationByBare : index.attestedVocalizedByBare;
  const checkSingle = (s: string): boolean => {
    const bareKey = normalizeBareNominal(s);
    if (!bareKey) return false;
    const list = attestedMap.get(bareKey);
    if (list && list.length > 0 && list.some((attested) => isVocalizedStemCompatible(s, attested))) {
      return true;
    }
    // Productive feminine derivation (ـة): if masculine stem (e.g. مُهَنْدِس / مُعَلِّم) is attested,
    // its productively derived feminine counterpart (مُهَنْدِسَة / مُعَلِّمَة) is attested as well.
    if (bareKey.endsWith('ة') && bareKey.length >= 4) {
      const mascList = attestedMap.get(bareKey.slice(0, -1));
      if (mascList && mascList.length > 0) {
        return mascList.some((attested) => {
          const cleanBase = attested.replace(/[\u064B-\u0650\u0652]+$/, '');
          return isVocalizedStemCompatible(s, `${cleanBase}\u064Eة`);
        });
      }
    }
    return false;
  };
  if (checkSingle(surface)) return true;

  // Peel attached vocalized proclitics (بِالـ / كَالـ / لِلـ / بِـ / لِـ / كَـ / وَـ / فَـ)
  const trimmed = surface.trim();
  if (/^(?:وَ|فَ)/.test(trimmed) && stripDiacritics(trimmed).length >= 4) {
    if (isSurfaceVocalizedAttested(trimmed.slice(2), index, evidenceOnly)) return true;
  }
  if (/^لِل/.test(trimmed) && stripDiacritics(trimmed).length >= 5) {
    if (checkSingle(`ال${trimmed.slice(2)}`)) return true;
  }
  if (/^(?:بِ|كَ|لِ)/.test(trimmed) && stripDiacritics(trimmed).length >= 4) {
    if (checkSingle(trimmed.slice(2))) return true;
  }
  // Peel trailing possessive enclitic pronouns (ـهُ / ـهِ / ـهَا / ـهُمْ / ـكَ / ـكِ / ـنَا / ـي)
  const encliticPatterns: RegExp[] = [
    /(?:هُمْ|هِمْ|هُمَا|هِمَا|هُنَّ|هِنَّ|كُمْ|كُنَّ)$/,
    /(?:هَا|نَا)$/,
    /(?:هُ|هِ|كَ|كِ)$/,
  ];
  for (const re of encliticPatterns) {
    if (re.test(trimmed)) {
      const stemWithCase = trimmed.replace(re, '').replace(/[\u064B-\u0650\u0652]+$/, '');
      if (stripDiacritics(stemWithCase).length >= 3) {
        if (checkSingle(stemWithCase)) return true;
        if (stemWithCase.endsWith('ت')) {
          if (checkSingle(`${stemWithCase.slice(0, -1)}ة`)) return true;
        }
      }
    }
  }
  return false;
}

export function clearLexiconIndexCache(): void {
  cachedLexiconIndex = null;
  clearMorphIndexCache();
  clearClassicPatternIndexCache();
}

export function lookupRootBySkeleton(skeleton: string, corpus: LexiconCorpus): RootEntry[] {
  const index = getOrBuildLexiconIndex(corpus);
  return index.rootBySkeleton.get(normalizeSkeleton(skeleton)) ?? [];
}

export function lookupBitmaskO1(root: string, corpus: LexiconCorpus): number {
  const index = getOrBuildLexiconIndex(corpus);
  return index.bitmaskByRoot.get(root) ?? getRootBitmask(root);
}

/**
 * Deterministic Cycle & Contradiction Gatekeeper for Arabic Ontology Packs:
 * 1. Verifies zero directed cycles in `ENTAILS` verb bridges (DFS 3-color check).
 * 2. Verifies zero directed cycles in `IS_A` nominal subsumptions (DFS 3-color check).
 * 3. Verifies zero self-contradictory `ENTAILS` + `OPPOSES` closures (no root A may
 *    transitively entail root B while A opposes B, nor entail two mutually opposing roots).
 */
export function validateOntologyGatekeeper(ontology: ArabicOntologyPack): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  // 1. Cycle detection on ENTAILS graph
  const entailsAdj = new Map<string, string[]>();
  for (const b of ontology.verbBridges) {
    if (b.kind !== 'ENTAILS') continue;
    if (b.fromRoot === b.toRoot) {
      errors.push(`Gatekeeper Cycle Reject: self-loop ENTAILS on root "${b.fromRoot}".`);
      continue;
    }
    const list = entailsAdj.get(b.fromRoot) ?? [];
    list.push(b.toRoot);
    entailsAdj.set(b.fromRoot, list);
  }

  const colorEntails = new Map<string, 0 | 1 | 2>();
  const dfsEntails = (node: string, path: string[]) => {
    colorEntails.set(node, 1);
    for (const next of entailsAdj.get(node) ?? []) {
      const c = colorEntails.get(next) ?? 0;
      if (c === 1) {
        errors.push(
          `Gatekeeper Cycle Reject: circular ENTAILS chain detected (${[...path, next].join(' ⇒ ')}).`
        );
      } else if (c === 0) {
        dfsEntails(next, [...path, next]);
      }
    }
    colorEntails.set(node, 2);
  };
  for (const root of entailsAdj.keys()) {
    if ((colorEntails.get(root) ?? 0) === 0) {
      dfsEntails(root, [root]);
    }
  }

  // 2. Cycle detection on IS_A subsumption graph
  const subAdj = new Map<string, string[]>();
  const norm = (s: string) => stripDiacritics(s).replace(/[أإآٱ]/g, 'ا').trim();
  for (const edge of ontology.subsumptions) {
    const child = norm(edge.childArabic);
    const parent = norm(edge.parentArabic);
    if (child === parent) {
      errors.push(`Gatekeeper Cycle Reject: self-subsumption "${edge.childArabic} ⊑ ${edge.parentArabic}".`);
      continue;
    }
    const list = subAdj.get(child) ?? [];
    list.push(parent);
    subAdj.set(child, list);
  }

  const colorSub = new Map<string, 0 | 1 | 2>();
  const dfsSub = (node: string, path: string[]) => {
    colorSub.set(node, 1);
    for (const next of subAdj.get(node) ?? []) {
      const c = colorSub.get(next) ?? 0;
      if (c === 1) {
        errors.push(
          `Gatekeeper Cycle Reject: circular IS_A hierarchy detected (${[...path, next].join(' ⊑ ')}).`
        );
      } else if (c === 0) {
        dfsSub(next, [...path, next]);
      }
    }
    colorSub.set(node, 2);
  };
  for (const node of subAdj.keys()) {
    if ((colorSub.get(node) ?? 0) === 0) {
      dfsSub(node, [node]);
    }
  }

  // 3. Contradiction check: ENTAILS closure vs OPPOSES
  const opposesBridges = ontology.verbBridges.filter((b) => b.kind === 'OPPOSES');
  if (opposesBridges.length > 0 && errors.length === 0) {
    const allRoots = new Set<string>([
      ...entailsAdj.keys(),
      ...opposesBridges.flatMap((b) => [b.fromRoot, b.toRoot]),
    ]);
    for (const start of allRoots) {
      const closure = new Set<string>([start]);
      const queue = [start];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const nxt of entailsAdj.get(cur) ?? []) {
          if (!closure.has(nxt)) {
            closure.add(nxt);
            queue.push(nxt);
          }
        }
      }
      for (const opp of opposesBridges) {
        if (closure.has(opp.fromRoot) && closure.has(opp.toRoot)) {
          errors.push(
            `Gatekeeper Contradiction Reject: root "${start}" transitively entails both "${opp.fromRoot}" and "${opp.toRoot}", which OPPOSE (${opp.id}).`
          );
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Exports the current corpus + ontology links in Bulk Root Pack v2 JSON format.
 */
export function exportBulkRootPackJson(
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): string {
  const roots: BulkRootPackEntry[] = corpus.roots.map((r) => {
    const radicals = extractRadicals(r.root);
    const rootClass = radicals ? classifyRoot(radicals) : 'sound';
    const bitmask10 = getRootBitmask(r.root, r.bitmask10);
    const links: BulkOntologyLinkSpec[] = ontology.verbBridges
      .filter((b) => b.fromRoot === r.root)
      .map((b) => ({
        kind: b.kind,
        target: b.toRoot,
        label: b.name,
      }));
    return {
      root: r.root,
      class: rootClass,
      bitmask10,
      gloss: r.core_meaning,
      human: Boolean(r.human),
      ...(r.verb_class ? { verb_class: r.verb_class } : {}),
      ...(r.jussive_vowel ? { jussive_vowel: r.jussive_vowel } : {}),
      ...(links.length > 0 ? { ontologyLinks: links } : {}),
    };
  });

  const payload: BulkRootPackPayload = {
    format: 'mizan-bulk-root-pack-v2',
    name: `Mīzān Root Pack (${roots.length} roots)`,
    count: roots.length,
    roots,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates and imports a Bulk Root Pack JSON (either raw array of BulkRootPackEntry
 * or `{ roots: [...] }`) through the Cycle & Contradiction Gatekeeper before
 * rebuilding the O(1) inverted index.
 */
export function validateAndImportBulkRootPack(
  rawJson: string,
  baseCorpus: LexiconCorpus,
  baseOntology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  options?: { deferIndex?: boolean }
): BulkPackImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      addedRoots: 0,
      skippedRoots: 0,
      addedOntologyLinks: 0,
      errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  const rawEntries: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).roots)
      ? ((parsed as Record<string, unknown>).roots as unknown[])
      : null;

  if (!rawEntries) {
    return {
      valid: false,
      addedRoots: 0,
      skippedRoots: 0,
      addedOntologyLinks: 0,
      errors: ['Expected a JSON array of root entries or an object containing a "roots" array.'],
    };
  }

  const errors: string[] = [];
  const existingRoots = new Set(baseCorpus.roots.map((r) => r.root));
  const mergedRoots: RootEntry[] = [...baseCorpus.roots];
  const mergedSubsumptions: NominalSubsumptionEdge[] = [...baseOntology.subsumptions];
  const mergedBridges: CrossRootVerbBridge[] = [...baseOntology.verbBridges];

  let addedRoots = 0;
  let skippedRoots = 0;
  let addedOntologyLinks = 0;

  rawEntries.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      errors.push(`roots[${idx}] must be an object.`);
      return;
    }
    const obj = item as Record<string, unknown>;
    const rootRaw = typeof obj.root === 'string' ? obj.root.trim() : '';
    const radicals = extractRadicals(rootRaw);
    if (!radicals) {
      errors.push(`roots[${idx}].root ("${rootRaw}") must be 3 hyphen-separated Arabic radicals.`);
      return;
    }

    let bitmask10: number | undefined;
    if (obj.bitmask10 !== undefined) {
      if (
        typeof obj.bitmask10 !== 'number' ||
        !Number.isInteger(obj.bitmask10) ||
        obj.bitmask10 < 1 ||
        obj.bitmask10 > 1023
      ) {
        errors.push(`roots[${idx}].bitmask10 must be an integer between 1 and 1023.`);
        return;
      }
      bitmask10 = obj.bitmask10;
    }

    const gloss =
      typeof obj.gloss === 'string' && obj.gloss.trim()
        ? obj.gloss.trim()
        : typeof obj.core_meaning === 'string' && obj.core_meaning.trim()
          ? obj.core_meaning.trim()
          : 'imported root';

    const isHuman = typeof obj.human === 'boolean' ? obj.human : undefined;

    if (!existingRoots.has(rootRaw)) {
      existingRoots.add(rootRaw);
      mergedRoots.push({
        root: rootRaw,
        core_meaning: gloss,
        ...(obj.verb_class === 'fa3ala' || obj.verb_class === 'fa3ila'
          ? { verb_class: obj.verb_class }
          : {}),
        ...(obj.jussive_vowel === 'kasra' ||
        obj.jussive_vowel === 'damma' ||
        obj.jussive_vowel === 'fatha'
          ? { jussive_vowel: obj.jussive_vowel }
          : {}),
        ...(bitmask10 !== undefined ? { bitmask10 } : {}),
        ...(isHuman !== undefined ? { human: isHuman } : {}),
        isBulkImported: true,
      });
      addedRoots++;
    } else {
      if (bitmask10 !== undefined) {
        const existingEntry = mergedRoots.find((r) => r.root === rootRaw);
        if (existingEntry && existingEntry.bitmask10 === undefined) {
          existingEntry.bitmask10 = bitmask10;
        }
      }
      skippedRoots++;
    }

    // Parse optional ontologyLinks
    if (Array.isArray(obj.ontologyLinks)) {
      for (const link of obj.ontologyLinks as Array<Record<string, unknown>>) {
        if (!link || typeof link !== 'object') continue;
        const kind = link.kind;
        const target = typeof link.target === 'string' ? link.target.trim() : '';
        if (!target) continue;

        if (kind === 'ENTAILS' || kind === 'OPPOSES') {
          if (!extractRadicals(target)) {
            errors.push(`roots[${idx}] ontologyLink target "${target}" must be a valid triliteral root.`);
            continue;
          }
          const dup = mergedBridges.some(
            (b) => b.kind === kind && b.fromRoot === rootRaw && b.toRoot === target
          );
          if (!dup) {
            mergedBridges.push({
              id: `BLK-${kind === 'ENTAILS' ? 'E' : 'O'}${mergedBridges.length + 1}`,
              kind,
              fromRoot: rootRaw,
              toRoot: target,
              name: typeof link.label === 'string' && link.label.trim() ? link.label.trim() : `${rootRaw} ${kind} ${target}`,
              description: `Imported via bulk root pack (${rootRaw} ${kind} ${target}).`,
              formalNotation: `${rootRaw}(?X, ?Y) ${kind === 'ENTAILS' ? '⇒' : '⊥'} ${target}(?X, ?Y)`,
            });
            addedOntologyLinks++;
          }
        } else if (kind === 'IS_A') {
          const dup = mergedSubsumptions.some(
            (s) => s.childArabic === rootRaw && s.parentArabic === target
          );
          if (!dup) {
            mergedSubsumptions.push({
              id: `BLK-SUB-${mergedSubsumptions.length + 1}`,
              childArabic: typeof link.label === 'string' && link.label.trim() ? link.label.trim() : rootRaw,
              parentArabic: target,
              childGloss: gloss,
              parentGloss: typeof link.targetGloss === 'string' ? link.targetGloss : target,
            });
            addedOntologyLinks++;
          }
        }
      }
    }
  });

  if (errors.length > 0) {
    return {
      valid: false,
      addedRoots: 0,
      skippedRoots,
      addedOntologyLinks: 0,
      errors,
    };
  }

  const candidateOntology: ArabicOntologyPack = {
    ...baseOntology,
    subsumptions: mergedSubsumptions,
    verbBridges: mergedBridges,
  };

  // Run Cycle & Contradiction Gatekeeper BEFORE indexing!
  const gate = validateOntologyGatekeeper(candidateOntology);
  if (!gate.valid) {
    return {
      valid: false,
      addedRoots: 0,
      skippedRoots,
      addedOntologyLinks: 0,
      errors: gate.errors,
    };
  }

  // Register dynamic bitmasks and build O(1) index
  for (const r of mergedRoots) {
    if (typeof r.bitmask10 === 'number') {
      registerDynamicRootBitmask(r.root, r.bitmask10);
    }
  }

  // Merge proper/common nouns from the pack. The root-pack validator previously
    // dropped them, so noun-only packs imported zero nouns.
    const rawProperNouns: unknown[] =
      parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).proper_nouns)
        ? ((parsed as Record<string, unknown>).proper_nouns as unknown[])
        : [];
    const mergedProperNouns: ProperNounEntry[] = [...baseCorpus.proper_nouns];
    const existingPN = new Set(mergedProperNouns.map((p) => p.surface));
    for (const item of rawProperNouns) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const surface = typeof o.surface === 'string' ? o.surface.trim() : '';
      const gender = o.gender === 'M' || o.gender === 'F' ? o.gender : null;
      const cases = Array.isArray(o.implicit_cases)
        ? (o.implicit_cases as unknown[]).filter(
            (c): c is GrammaticalCase => c === 'Nom' || c === 'Acc' || c === 'Gen',
          )
        : [];
      if (!surface || !gender || cases.length === 0) continue;
      if (existingPN.has(surface)) continue;
      existingPN.add(surface);
      mergedProperNouns.push({
        surface,
        gender,
        implicit_cases: cases,
        ...(typeof o.root === 'string' ? { root: o.root } : {}),
        ...(typeof o.gloss === 'string' ? { gloss: o.gloss } : {}),
        ...(o.category === 'common' || o.category === 'proper' || o.category === 'location' || o.category === 'attested' || o.category === 'attested-verb'
          ? { category: o.category }
          : {}),
        ...(o.diptote === true ? { diptote: true } : {}),
      });
    }

    const nextCorpus: LexiconCorpus = {
      ...baseCorpus,
      roots: mergedRoots,
      proper_nouns: mergedProperNouns,
    };

  // deferIndex: batch loaders import several packs in canonical order
  // and build the (seconds-long) index once on first use, instead of
  // rebuilding morph+classic indexes after every pack. Corpus entries
  // and order are identical; only index timing changes.
  if (options?.deferIndex) {
    return {
      valid: true, addedRoots, skippedRoots, addedOntologyLinks,
      corpus: nextCorpus, ontology: candidateOntology,
      indexStats: { indexedRootCount: nextCorpus.roots.length, totalIndexedSkeletons: 0, buildMs: 0 },
      errors: [],
    };
  }
  const idx = getOrBuildLexiconIndex(nextCorpus);

  return {
    valid: true,
    addedRoots,
    skippedRoots,
    addedOntologyLinks,
    corpus: nextCorpus,
    ontology: candidateOntology,
    indexStats: {
      indexedRootCount: idx.indexedRootCount,
      totalIndexedSkeletons: idx.totalIndexedSkeletons,
      buildMs: idx.buildMs,
    },
    errors: [],
  };
}

// =========================================================================
// DETERMINISTIC 500-ROOT STRESS PACK GENERATOR
// =========================================================================

const SOUND_CONSONANTS_C1 = ['ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه'];
const SOUND_CONSONANTS_C2 = ['ب', 'ج', 'ح', 'د', 'ر', 'ز', 'س', 'ش', 'ص', 'ع', 'ف', 'ق', 'ك', 'ل', 'م', 'ن'];
const SOUND_CONSONANTS_C3 = ['ب', 'ت', 'ج', 'ح', 'د', 'ر', 'ز', 'س', 'ش', 'ص', 'ع', 'ف', 'ق', 'ك', 'ل', 'م', 'ن'];

const BITMASK_PRESETS: VerbFormId[][] = [
  ['I', 'II', 'IV'],
  ['I', 'II', 'V', 'VIII'],
  ['I', 'III', 'VI'],
  ['I', 'IV', 'X'],
  ['I', 'II', 'VII'],
  ['I', 'VIII', 'X'],
  ['I', 'II', 'IV', 'V'],
  ['I', 'IV', 'VIII'],
];

const SEMANTIC_DOMAINS = [
  'motion', 'craft', 'cognition', 'governance', 'commerce',
  'architecture', 'navigation', 'agriculture', 'astronomy', 'jurisprudence',
  'poetry', 'medicine', 'logic', 'optics', 'acoustics', 'engineering',
];

/**
 * Deterministically builds a Gatekeeper-validated 500-root corpus & ontology pack
 * combining the curated Classical/MSA seed roots with structured triliteral roots
 * spanning Sound, Hollow, Defective, Assimilated, and Doubled classes.
 */
export function generate500RootStressPack(
  baseCorpus: LexiconCorpus = DEFAULT_LEXICON,
  baseOntology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  targetCount = 500
): {
  corpus: LexiconCorpus;
  ontology: ArabicOntologyPack;
  packPayload: BulkRootPackPayload;
  addedCount: number;
  classBreakdown: Record<RootClass, number>;
} {
  const existing = new Set(baseCorpus.roots.map((r) => r.root));
  const generated: BulkRootPackEntry[] = [];
  const needed = Math.max(0, targetCount - baseCorpus.roots.length);

  // Guard core seed skeletons so synthetic stress roots never create noisy collisions on flagship test words
  const protectedSkeletons = new Set([
    'كتب', 'طلب', 'درس', 'علم', 'ضرب', 'سلم', 'اذى', 'قول', 'كون', 'بيع',
    'دعو', 'رمي', 'بني', 'وصل', 'مدد', 'حقق', 'جدد', 'جهد', 'خرج', 'كسر',
    'حمر', 'صدق', 'كذب', 'عدل', 'ظلم', 'رسل', 'حكم', 'عمل', 'فهم', 'قرأ',
  ]);

  const tryAdd = (c1: string, c2: string, c3: string, glossPrefix: string, human: boolean, idxSeed: number): boolean => {
    if (generated.length >= needed) return false;
    if (c1 === c2) return false; // Classical Arabic phonotactic ban on identical C1 === C2
    const rootStr = `${c1}-${c2}-${c3}`;
    const skel = normalizeSkeleton(`${c1}${c2}${c3}`);
    if (existing.has(rootStr) || protectedSkeletons.has(skel)) return false;

    existing.add(rootStr);
    const radicals: [string, string, string] = [c1, c2, c3];
    const rClass = classifyRoot(radicals);
    const allowed = BITMASK_PRESETS[idxSeed % BITMASK_PRESETS.length];
    const bitmask10 = encodeFormsBitmask(allowed);
    const domain = SEMANTIC_DOMAINS[idxSeed % SEMANTIC_DOMAINS.length];

    // Add safe acyclic ontology ENTAILS links into core leaf roots for a subset of generated roots
    const ontologyLinks: BulkOntologyLinkSpec[] | undefined =
      idxSeed % 17 === 0
        ? [{ kind: 'ENTAILS', target: 'ف-ه-م', label: `${domain} entails comprehension` }]
        : idxSeed % 23 === 0
          ? [{ kind: 'ENTAILS', target: 'ع-م-ل', label: `${domain} entails action` }]
          : undefined;

    generated.push({
      root: rootStr,
      class: rClass,
      bitmask10,
      gloss: `${glossPrefix} (${domain} #${generated.length + 1})`,
      human,
      jussive_vowel: idxSeed % 3 === 0 ? 'damma' : idxSeed % 3 === 1 ? 'kasra' : 'fatha',
      ...(ontologyLinks ? { ontologyLinks } : {}),
    });
    return true;
  };

  let seed = 1;

  // 1. Add 45 Hollow roots (C2 = و or ي)
  for (const c1 of SOUND_CONSONANTS_C1) {
    for (const c3 of ['ب', 'ر', 'ز', 'ق', 'ل', 'م', 'ن']) {
      if (generated.length >= Math.min(needed, 45)) break;
      if (c1 === c3) continue;
      const c2 = seed % 2 === 0 ? 'و' : 'ي';
      tryAdd(c1, c2, c3, 'hollow root', false, seed++);
    }
    if (generated.length >= Math.min(needed, 45)) break;
  }

  // 2. Add 45 Defective roots (C3 = و or ي)
  const targetDef = Math.min(needed, 90);
  for (const c1 of SOUND_CONSONANTS_C1) {
    for (const c2 of SOUND_CONSONANTS_C2) {
      if (generated.length >= targetDef) break;
      const c3 = seed % 2 === 0 ? 'و' : 'ي';
      tryAdd(c1, c2, c3, 'defective root', false, seed++);
    }
    if (generated.length >= targetDef) break;
  }

  // 3. Add 35 Assimilated roots (C1 = و)
  const targetAssim = Math.min(needed, 125);
  for (const c2 of SOUND_CONSONANTS_C2) {
    for (const c3 of SOUND_CONSONANTS_C3) {
      if (generated.length >= targetAssim) break;
      if (c2 === c3) continue;
      tryAdd('و', c2, c3, 'assimilated root', false, seed++);
    }
    if (generated.length >= targetAssim) break;
  }

  // 4. Add 35 Doubled roots (C2 === C3)
  const targetDoubled = Math.min(needed, 160);
  for (const c1 of SOUND_CONSONANTS_C1) {
    for (const c2 of SOUND_CONSONANTS_C2) {
      if (generated.length >= targetDoubled) break;
      tryAdd(c1, c2, c2, 'doubled root', false, seed++);
    }
    if (generated.length >= targetDoubled) break;
  }

  // 5. Fill remaining up to 500 with Sound roots (C1 != C2 != C3)
  for (const c1 of SOUND_CONSONANTS_C1) {
    for (const c2 of SOUND_CONSONANTS_C2) {
      for (const c3 of SOUND_CONSONANTS_C3) {
        if (generated.length >= needed) break;
        if (c2 === c3 || c1 === c3) continue;
        tryAdd(c1, c2, c3, 'sound root', seed % 9 === 0, seed++);
      }
      if (generated.length >= needed) break;
    }
    if (generated.length >= needed) break;
  }

  const packPayload: BulkRootPackPayload = {
    format: 'mizan-bulk-root-pack-v2',
    name: `Mīzān ${targetCount}-Root Stress Pack`,
    count: generated.length,
    roots: generated,
  };

  const imported = validateAndImportBulkRootPack(
    JSON.stringify(packPayload),
    baseCorpus,
    baseOntology
  );

  const finalCorpus = imported.corpus ?? baseCorpus;
  const finalOntology = imported.ontology ?? baseOntology;

  const classBreakdown: Record<RootClass, number> = {
    sound: 0,
    hollow: 0,
    defective: 0,
    assimilated: 0,
    doubled: 0,
  };
  for (const r of finalCorpus.roots) {
    const rads = extractRadicals(r.root);
    if (rads) {
      classBreakdown[classifyRoot(rads)]++;
    }
  }

  return {
    corpus: finalCorpus,
    ontology: finalOntology,
    packPayload,
    addedCount: imported.addedRoots,
    classBreakdown,
  };
}
