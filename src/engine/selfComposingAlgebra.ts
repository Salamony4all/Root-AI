/**
 * ============================================================================
 * SELF-COMPOSING ARABIC ROOT ALGEBRA ENGINE (الجبر الجذري ذاتي التركيب)
 * ============================================================================
 *
 * Pure algorithmic, zero-hardcoding, zero-LLM compositional intelligence core
 * grounded in Classical Arabic root-pattern (`ف-ع-ل`) mathematical algebra:
 *
 *   1. PRIME-FACTORED CONCEPT LATTICE:
 *      Every concept seeded in chat compiles into an algebraic atom:
 *        Rad(C) = lcm( p(root(C)), Π p(ontology_i), Π p(trait_j) )
 *      with its 10-bit Classical Arabic Verb-Form compatibility mask β(r) ∈ {0,1}¹⁰.
 *
 *   2. EXACT BIGINT LATTICE OPERATORS (Meet / Join / Differential Delta):
 *      Given any concepts A, B:
 *        - Meet (Shared Essence):         G = gcd(Rad(A), Rad(B))
 *        - Join (Compositional Space):    L = lcm(Rad(A), Rad(B))
 *        - Directional Generative Delta:  Δ(A→B) = L / Rad(A),  Δ(B→A) = L / Rad(B)
 *        - Morphological Resonance Mask:  β_shared = β(r_A) & β(r_B)
 *
 *   3. ARABIC MORPHOLOGICAL OPERATOR COMPOSITION (Forms I–X):
 *      Selects the highest-resonance Classical Arabic verb-form operator
 *      (Form VI reciprocal equilibrium, Form III mutual coupling, Form VIII
 *      structural synthesis, Form IV causative induction, Form X extraction,
 *      Form II intensification) and synthesizes authentic conjugated Arabic
 *      paradigms via the FST (`synthesizeFormParadigm`).
 *
 *   4. SELF-INDUCED REUSABLE CROSS-DOMAIN LAWS & PARAMETRIC BLUEPRINTS:
 *      Automatically induces and persists a reusable algebraic law in the
 *      session lattice, discovers transitive prime-factor links across
 *      previously seeded concepts, composes original EN/AR multi-paragraph
 *      intelligence, and generates a dual-pole harmonic SVG blueprint.
 */

import {
  ArabicOntologyPack,
  DEFAULT_ARABIC_ONTOLOGY,
  getSubsumptionChain,
} from './arabicOntology';
import { DEFAULT_LEXICON, LexiconCorpus, stripDiacritics } from './lexicon';
import { splitRootRadicals, synthesizeFormParadigm } from './morphology';
import { VerbFormId } from './phonology';
import { bigIntGcd, bigIntLcm, nthPrime } from './primeBasisAlgebra';
import { decodeFormsBitmask, encodeFormsBitmask, getAllowedFormsForRoot } from './rootMatrix';
import { deriveTriliteralRootFromArabicSurface, extractWordSeeds } from './seedGenerator';

// ============================================================================
// 1. CORE TYPES
// ============================================================================

export type SelfCompositionMode = 'COMPOSE' | 'DESIGN' | 'COMPARE' | 'ANALOGY' | 'LAWS_RECALL';

export interface MorphologicalOperatorSpec {
  readonly form: VerbFormId;
  readonly arabicName: string;
  readonly patternAr: string;
  readonly operatorRoleEn: string;
  readonly operatorRoleAr: string;
  readonly mechanismVerbEn: string;
  readonly mechanismVerbAr: string;
}

export const MORPHOLOGICAL_OPERATORS: Readonly<Record<VerbFormId, MorphologicalOperatorSpec>> = {
  I: {
    form: 'I',
    arabicName: 'الفعل المجرد',
    patternAr: 'فَعَلَ',
    operatorRoleEn: 'intrinsic base action',
    operatorRoleAr: 'الفعل الجوهري الأساسي',
    mechanismVerbEn: 'grounds and anchors',
    mechanismVerbAr: 'يؤسس ويرتكز على',
  },
  II: {
    form: 'II',
    arabicName: 'التفعيل التكثيفي',
    patternAr: 'فَعَّلَ',
    operatorRoleEn: 'intensive transformation',
    operatorRoleAr: 'التحويل التكثيفي والتفعيل',
    mechanismVerbEn: 'amplifies and refines',
    mechanismVerbAr: 'يكثّف ويُفعّل',
  },
  III: {
    form: 'III',
    arabicName: 'المفاعلة التبادلية',
    patternAr: 'فَاعَلَ',
    operatorRoleEn: 'direct mutual coupling',
    operatorRoleAr: 'الاقتران التبادلي المباشر',
    mechanismVerbEn: 'couples directly with',
    mechanismVerbAr: 'يقترن تبادليًّا مع',
  },
  IV: {
    form: 'IV',
    arabicName: 'الإفعال السببي',
    patternAr: 'أَفْعَلَ',
    operatorRoleEn: 'causative induction',
    operatorRoleAr: 'الإحداث السببي والتوليد',
    mechanismVerbEn: 'induces new state in',
    mechanismVerbAr: 'يُحدث أثرًا توليديًّا في',
  },
  V: {
    form: 'V',
    arabicName: 'التفعّل الذاتي',
    patternAr: 'تَفَعَّلَ',
    operatorRoleEn: 'gradual self-adaptation',
    operatorRoleAr: 'التكيّف الداخلي المتدرج',
    mechanismVerbEn: 'adapts structurally through',
    mechanismVerbAr: 'يتكيّف بنيويًّا عبر',
  },
  VI: {
    form: 'VI',
    arabicName: 'التفاعل المتوازن',
    patternAr: 'تَفَاعَلَ',
    operatorRoleEn: 'reciprocal co-evolution',
    operatorRoleAr: 'التفاعل المتبادل والتوازن',
    mechanismVerbEn: 'enters reciprocal equilibrium with',
    mechanismVerbAr: 'يدخل في تفاعل متبادل مع',
  },
  VII: {
    form: 'VII',
    arabicName: 'الانفعال الانعكاسي',
    patternAr: 'انْفَعَلَ',
    operatorRoleEn: 'receptive phase transition',
    operatorRoleAr: 'التحول الاستجابي والانفعال',
    mechanismVerbEn: 'yields phase transitions under',
    mechanismVerbAr: 'يتحول استجابيًّا بتأثير',
  },
  VIII: {
    form: 'VIII',
    arabicName: 'الافتعال البنيوي',
    patternAr: 'افْتَعَلَ',
    operatorRoleEn: 'structural internalization and synthesis',
    operatorRoleAr: 'التركيب البنيوي والامتزاج',
    mechanismVerbEn: 'synthesizes structurally with',
    mechanismVerbAr: 'يمتزج بنيويًّا مع',
  },
  IX: {
    form: 'IX',
    arabicName: 'الافعِلال اللوني والشكلي',
    patternAr: 'افْعَلَّ',
    operatorRoleEn: 'distinctive state manifestation',
    operatorRoleAr: 'التجلّي الشكلي والنوعي',
    mechanismVerbEn: 'manifests distinct qualities beside',
    mechanismVerbAr: 'يتجلّى بسمات نوعية مع',
  },
  X: {
    form: 'X',
    arabicName: 'الاستفعال الاستخلاصي',
    patternAr: 'اسْتَفْعَلَ',
    operatorRoleEn: 'purposeful utility extraction',
    operatorRoleAr: 'الاستخلاص الوظيفي والتسخير',
    mechanismVerbEn: 'extracts functional utility from',
    mechanismVerbAr: 'يستخلص منفعةً وظيفيةً من',
  },
};

export interface PrimeLabeledFactor {
  readonly label: string;
  readonly arabicLabel: string;
  readonly root: string;
  readonly primeStr: string;
}

export interface LatticeConceptAtom {
  readonly key: string;
  readonly term: string;
  readonly arabicSurface: string;
  readonly root: string;
  readonly rootPrimeStr: string;
  readonly formBitmask: number;
  readonly allowedForms: readonly VerbFormId[];
  readonly ontologyFactors: readonly PrimeLabeledFactor[];
  readonly traitFactors: readonly PrimeLabeledFactor[];
  readonly properties: readonly string[];
  readonly extract: string;
  readonly radicalStr: string;
  readonly addedAt: number;
}

export interface InducedCompositionLaw {
  readonly id: string;
  readonly leftKey: string;
  readonly rightKey: string;
  readonly leftTerm: string;
  readonly rightTerm: string;
  readonly leftRoot: string;
  readonly rightRoot: string;
  readonly sharedPrimeGcdStr: string;
  readonly composedPrimeLcmStr: string;
  readonly sharedLabels: readonly string[];
  readonly operatorForm: VerbFormId;
  readonly operatorPatternAr: string;
  readonly leftFormArabic: string;
  readonly rightFormArabic: string;
  readonly symbolicFormula: string;
  readonly englishSummary: string;
  readonly arabicSummary: string;
  readonly interactionSummary?: string;
  readonly couplingScore: number;
  readonly createdAt: number;
}

export interface SynthesisSvgPrimitive {
  readonly shape: 'circle' | 'line' | 'polygon' | 'path';
  readonly cx?: number;
  readonly cy?: number;
  readonly r?: number;
  readonly x1?: number;
  readonly y1?: number;
  readonly x2?: number;
  readonly y2?: number;
  readonly points?: string;
  readonly d?: string;
  readonly stroke: string;
  readonly fill: string;
  readonly strokeWidth: number;
  readonly opacity: number;
  readonly dashArray?: string;
}

export interface SelfComposedBlueprint {
  readonly title: string;
  readonly subtitle: string;
  readonly leftTerm: string;
  readonly rightTerm: string;
  readonly leftRoot: string;
  readonly rightRoot: string;
  readonly operatorForm: VerbFormId;
  readonly operatorPatternAr: string;
  readonly operatorArabicLabel: string;
  readonly couplingScore: number;
  readonly symmetryOrder: number;
  readonly accentLeftHex: string;
  readonly accentRightHex: string;
  readonly bridgeHex: string;
  readonly svgViewBox: string;
  readonly svgPrimitives: readonly SynthesisSvgPrimitive[];
  readonly lawFormula: string;
  readonly emergentCapabilities: readonly string[];
}

export interface RootAlgebraLattice {
  readonly concepts: Readonly<Record<string, LatticeConceptAtom>>;
  readonly conceptOrder: readonly string[];
  readonly laws: readonly InducedCompositionLaw[];
  readonly primeToRoot: Readonly<Record<string, string>>;
  readonly rootToPrime: Readonly<Record<string, string>>;
}

export interface SelfCompositionIntent {
  readonly mode: SelfCompositionMode;
  readonly language: 'EN' | 'AR';
  readonly terms: readonly string[];
  readonly usesSessionPronouns: boolean;
  readonly wantsVisualBlueprint: boolean;
}

export interface SelfCompositionResult {
  readonly mode: SelfCompositionMode;
  readonly language: 'EN' | 'AR';
  readonly concepts: readonly LatticeConceptAtom[];
  readonly sharedGcd: bigint;
  readonly composedLcm: bigint;
  readonly deltaLeftToRight: bigint;
  readonly deltaRightToLeft: bigint;
  readonly couplingScore: number;
  readonly sharedLabels: readonly string[];
  readonly leftUniqueTraits: readonly string[];
  readonly rightUniqueTraits: readonly string[];
  readonly operator: MorphologicalOperatorSpec;
  readonly synthesizedForms: ReadonlyArray<{
    readonly term: string;
    readonly root: string;
    readonly past3ms: string;
    readonly masdar: string;
    readonly activeParticiple: string;
  }>;
  readonly inducedLaw: InducedCompositionLaw;
  readonly relatedSessionTerms: readonly string[];
  readonly prose: string;
  readonly blueprint?: SelfComposedBlueprint;
  readonly nextLattice: RootAlgebraLattice;
}

// ============================================================================
// 2. PURE ALGORITHMIC ARABIC ROOT -> PRIME ALLOCATOR (ZERO HARDCODED TABLES)
// ============================================================================

const ARABIC_ABJAD_ORDER = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';

function normalizeArabicLetter(ch: string): string {
  if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ' || ch === 'ء') return 'ا';
  if (ch === 'ى' || ch === 'ئ') return 'ي';
  if (ch === 'ؤ') return 'و';
  if (ch === 'ة') return 'ت';
  return ch;
}

function letterOrdinal(ch: string): number {
  const norm = normalizeArabicLetter(ch);
  const idx = ARABIC_ABJAD_ORDER.indexOf(norm);
  if (idx >= 0) return idx + 1;
  return (norm.charCodeAt(0) % 28) + 1;
}

export function createEmptyRootAlgebraLattice(): RootAlgebraLattice {
  return {
    concepts: {},
    conceptOrder: [],
    laws: [],
    primeToRoot: {},
    rootToPrime: {},
  };
}

/**
 * Bijectively and deterministically assigns a prime p(r) ∈ ℙ to any Arabic root `r`
 * inside the lattice without collisions and without hardcoded lookup tables.
 */
export function allocateRootPrime(
  rawRoot: string,
  lattice: RootAlgebraLattice
): { prime: bigint; nextLattice: RootAlgebraLattice } {
  const cleanRoot = rawRoot.trim() || 'ع-ل-م';
  const existing = lattice.rootToPrime[cleanRoot];
  if (existing) {
    return { prime: BigInt(existing), nextLattice: lattice };
  }

  const parts = cleanRoot
    .split('-')
    .map((s) => s.trim())
    .filter(Boolean);
  let hash = 0;
  for (let i = 0; i < parts.length; i++) {
    const ord = letterOrdinal(parts[i][0] ?? 'ع');
    hash = hash * 31 + ord * (i + 3);
  }
  if (hash === 0) {
    for (let i = 0; i < cleanRoot.length; i++) {
      hash = hash * 31 + cleanRoot.charCodeAt(i);
    }
  }

  // Reserve prime indices 0..11 for structural/modality primes; concepts begin at index 12 (prime 41+)
  let idx = 12 + (Math.abs(hash) % 1200);
  let prime = nthPrime(idx);
  while (
    lattice.primeToRoot[prime.toString()] &&
    lattice.primeToRoot[prime.toString()] !== cleanRoot
  ) {
    idx += 1;
    prime = nthPrime(idx);
  }

  const primeStr = prime.toString();
  return {
    prime,
    nextLattice: {
      ...lattice,
      primeToRoot: { ...lattice.primeToRoot, [primeStr]: cleanRoot },
      rootToPrime: { ...lattice.rootToPrime, [cleanRoot]: primeStr },
    },
  };
}

export function normalizeConceptKey(term: string): string {
  return stripDiacritics(term)
    .toLowerCase()
    .replace(/^ال/, '')
    .replace(/^(?:a|an|the)\s+/i, '')
    .replace(/[^a-z0-9\u0600-\u06FF\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isArabicStr(s: string): boolean {
  return /[\u0600-\u06FF]/.test(s);
}

function capitalizeWord(s: string): string {
  const t = s.trim();
  if (!t) return t;
  return t[0].toUpperCase() + t.slice(1);
}

const ENGLISH_NOISE_WORDS = new Set([
  'that', 'this', 'with', 'from', 'into', 'over', 'under', 'about', 'which', 'their', 'there',
  'these', 'those', 'have', 'been', 'being', 'were', 'also', 'such', 'more', 'most', 'very',
  'some', 'many', 'much', 'known', 'used', 'form', 'forms', 'type', 'kind', 'often', 'called',
  'well', 'both', 'each', 'only', 'than', 'then', 'when', 'where', 'while', 'whether', 'either',
  'neither', 'however', 'because', 'within', 'without', 'even', 'though',
  'first', 'second', 'main', 'part', 'made', 'make', 'makes', 'other', 'between', 'through',
]);

function extractInformativeTraits(
  term: string,
  extract: string,
  properties: readonly string[]
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const termLow = term.toLowerCase();

  for (const p of properties) {
    const cleaned = p.replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 3 && !seen.has(cleaned.toLowerCase())) {
      seen.add(cleaned.toLowerCase());
      out.push(cleaned);
    }
  }

  // Pull salient domain words from extract algorithmically (frequency + positional weight)
  const tokens = extract
    .replace(/['’]s\b/g, '')
    .split(/[^a-zA-Z0-9\u0600-\u06FF-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4);

  const freq = new Map<string, { display: string; score: number }>();
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const low = raw.toLowerCase();
    if (low === termLow || ENGLISH_NOISE_WORDS.has(low) || /^\d+$/.test(low)) continue;
    const prev = freq.get(low);
    const posBonus = i < 24 ? 1.5 : 1.0;
    freq.set(low, {
      display: prev?.display ?? raw.toLowerCase(),
      score: (prev?.score ?? 0) + posBonus,
    });
  }

  const ranked = [...freq.values()]
    .sort((a, b) => b.score - a.score)
    .map((x) => x.display);

  for (const w of ranked) {
    if (out.length >= 6) break;
    if (!seen.has(w.toLowerCase())) {
      seen.add(w.toLowerCase());
      out.push(w);
    }
  }
  return out.slice(0, 6);
}

// ============================================================================
// 3. REGISTER CONCEPT INTO LIVE ROOT ALGEBRA LATTICE
// ============================================================================

export function registerConceptInLattice(params: {
  lattice: RootAlgebraLattice;
  term: string;
  arabicSurface?: string;
  root?: string;
  categories?: ReadonlyArray<{ en: string; ar: string; root?: string }>;
  properties?: readonly string[];
  extract?: string;
  corpus?: LexiconCorpus;
  ontology?: ArabicOntologyPack;
}): { atom: LatticeConceptAtom; nextLattice: RootAlgebraLattice } {
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  let workLattice = params.lattice;

  const key = normalizeConceptKey(params.term);
  const seeds = extractWordSeeds(params.term, corpus).seeds;
  const arabicSurface =
    params.arabicSurface && isArabicStr(params.arabicSurface)
      ? params.arabicSurface
      : seeds[0]?.arabicLemma ?? params.term;

  const derivedRoot =
    params.root && splitRootRadicals(params.root)
      ? params.root
      : seeds[0]?.root && splitRootRadicals(seeds[0].root)
        ? seeds[0].root
        : deriveTriliteralRootFromArabicSurface(arabicSurface, corpus).root || 'ع-ل-م';

  const rootAlloc = allocateRootPrime(derivedRoot, workLattice);
  workLattice = rootAlloc.nextLattice;
  const rootPrime = rootAlloc.prime;

  const allowedForms = getAllowedFormsForRoot(derivedRoot);
  const formBitmask = encodeFormsBitmask(allowedForms);

  // Ontology factors (subsumption chain + IS_A categories) -> exact primes
  const ontologyFactors: PrimeLabeledFactor[] = [];
  const seenOnt = new Set<string>();

  const chainSurfaces = getSubsumptionChain(arabicSurface, ontology).slice(1, 5);
  for (const parentAr of chainSurfaces) {
    const bareParent = stripDiacritics(parentAr).replace(/^ال/, '');
    const matchedEdge = ontology.subsumptions.find(
      (e) =>
        stripDiacritics(e.parentArabic).replace(/^ال/, '') === bareParent ||
        stripDiacritics(e.childArabic).replace(/^ال/, '') === bareParent
    );
    const label =
      matchedEdge
        ? (stripDiacritics(matchedEdge.parentArabic).replace(/^ال/, '') === bareParent
            ? matchedEdge.parentGloss
            : matchedEdge.childGloss)
            .split(',')[0]
            ?.trim() || parentAr
        : parentAr;
    if (seenOnt.has(label.toLowerCase())) continue;
    seenOnt.add(label.toLowerCase());
    const ontRoot =
      deriveTriliteralRootFromArabicSurface(parentAr, corpus).root || 'ك-و-ن';
    const alloc = allocateRootPrime(ontRoot, workLattice);
    workLattice = alloc.nextLattice;
    ontologyFactors.push({
      label,
      arabicLabel: parentAr,
      root: ontRoot,
      primeStr: alloc.prime.toString(),
    });
  }

  for (const cat of params.categories ?? []) {
    const label = cat.en.trim();
    if (!label || seenOnt.has(label.toLowerCase())) continue;
    seenOnt.add(label.toLowerCase());
    const catRoot =
      cat.root && splitRootRadicals(cat.root)
        ? cat.root
        : deriveTriliteralRootFromArabicSurface(cat.ar || label, corpus).root || 'ن-و-ع';
    const alloc = allocateRootPrime(catRoot, workLattice);
    workLattice = alloc.nextLattice;
    ontologyFactors.push({
      label,
      arabicLabel: cat.ar || label,
      root: catRoot,
      primeStr: alloc.prime.toString(),
    });
  }

  // Salient trait/property factors -> Arabic root primes
  const cleanExtract = (params.extract ?? '').replace(/\s+/g, ' ').trim();
  const traits = extractInformativeTraits(params.term, cleanExtract, params.properties ?? []);
  const traitFactors: PrimeLabeledFactor[] = [];
  const seenTraitRoots = new Set<string>([derivedRoot]);

  for (const trait of traits) {
    const tSeeds = extractWordSeeds(trait, corpus).seeds;
    const tRoot =
      tSeeds[0]?.root && splitRootRadicals(tSeeds[0].root)
        ? tSeeds[0].root
        : deriveTriliteralRootFromArabicSurface(trait, corpus).root;
    if (!tRoot || !splitRootRadicals(tRoot) || seenTraitRoots.has(tRoot)) continue;
    seenTraitRoots.add(tRoot);
    const alloc = allocateRootPrime(tRoot, workLattice);
    workLattice = alloc.nextLattice;
    traitFactors.push({
      label: trait,
      arabicLabel: tSeeds[0]?.arabicLemma ?? trait,
      root: tRoot,
      primeStr: alloc.prime.toString(),
    });
  }

  // Compute exact composite square-free semantic radical via BigInt lcm
  let radical = rootPrime;
  for (const ofac of ontologyFactors) {
    radical = bigIntLcm(radical, BigInt(ofac.primeStr));
  }
  for (const tfac of traitFactors) {
    radical = bigIntLcm(radical, BigInt(tfac.primeStr));
  }

  const prev = workLattice.concepts[key];
  const atom: LatticeConceptAtom = {
    key,
    term: params.term.trim(),
    arabicSurface,
    root: derivedRoot,
    rootPrimeStr: rootPrime.toString(),
    formBitmask,
    allowedForms,
    ontologyFactors:
      ontologyFactors.length > 0 ? ontologyFactors : (prev?.ontologyFactors ?? []),
    traitFactors: traitFactors.length > 0 ? traitFactors : (prev?.traitFactors ?? []),
    properties:
      (params.properties?.length ?? 0) > 0 ? [...(params.properties ?? [])] : (prev?.properties ?? []),
    extract: cleanExtract.length >= (prev?.extract.length ?? 0) ? cleanExtract : (prev?.extract ?? cleanExtract),
    radicalStr: radical.toString(),
    addedAt: Date.now(),
  };

  const nextOrder = [
    ...workLattice.conceptOrder.filter((k) => k !== key),
    key,
  ];

  return {
    atom,
    nextLattice: {
      ...workLattice,
      concepts: { ...workLattice.concepts, [key]: atom },
      conceptOrder: nextOrder,
    },
  };
}

// ============================================================================
// 4. NATURAL-LANGUAGE INTENT PARSER (ZERO SLASH COMMANDS)
// ============================================================================

function cleanExtractedTerm(raw: string): string {
  return raw
    .replace(/[؟?!.,;:]+$/g, '')
    .replace(/^(?:the|a|an|both|between|from|of|using|with)\s+/i, '')
    .replace(/\s+(?:together|into\s+(?:a|an)\s+.+|as\s+(?:a|an)\s+.+|concept|idea)$/i, '')
    .replace(/^(?:بين|من|مع)\s+/, '')
    .trim();
}

function splitConceptPair(rawSegment: string): string[] {
  const cleaned = rawSegment
    .replace(/[؟?!.]+$/g, '')
    .replace(/\s+into\s+(?:a\s+|an\s+)?(?:new\s+)?(?:system|design|tool|architecture|concept|model|solution|framework|app|product).*$/i, '')
    .replace(/\s+(?:interact|connect|relate|work\s+together|combine|compare|differ|fit\s+together).*$/i, '')
    .replace(/\s+(?:لإنشاء|لبناء|لتصميم|في\s+نظام|في\s+تصميم).*$/, '')
    .trim();

  // Split by EN "and" / "+" / "with" / "vs" / "versus" or AR "و" / "مع" / "أو"
  const enSplit = cleaned.split(/\s+(?:and|with|vs\.?|versus|\+|&)\s+/i);
  if (enSplit.length >= 2) {
    return enSplit.map(cleanExtractedTerm).filter((t) => t.length >= 2).slice(0, 3);
  }

  // Arabic conjunction split: "الماء والحديد" or "الماء مع الحديد"
  const arWithSplit = cleaned.split(/\s+(?:مع|و|أو)\s+/);
  if (arWithSplit.length >= 2) {
    return arWithSplit.map(cleanExtractedTerm).filter((t) => t.length >= 2).slice(0, 3);
  }
  const arAttachedWaw = cleaned.match(/^([\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)?)\s+و([\u0600-\u06FF]{2,}(?:\s+[\u0600-\u06FF]+)?)$/);
  if (arAttachedWaw) {
    return [cleanExtractedTerm(arAttachedWaw[1]), cleanExtractedTerm(arAttachedWaw[2])].filter(
      (t) => t.length >= 2
    );
  }

  return [];
}

/**
 * Detects natural multi-concept composition, analogy, comparison, system design,
 * pronoun follow-up ("combine them"), and induced-law recall prompts in EN & AR.
 */
export function parseSelfCompositionIntent(rawInput: string): SelfCompositionIntent | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const isAr = isArabicStr(trimmed);
  const lower = trimmed.toLowerCase();

  // 1. Law / Discovery Recall
  if (
    /^(?:what\s+(?:laws?|patterns?|connections?|principles?|rules?)\s+(?:have\s+you\s+)?(?:discovered|induced|learned|found)|show\s+(?:me\s+)?(?:your\s+|the\s+)?(?:induced\s+|discovered\s+)?laws|what\s+have\s+you\s+synthesized)/i.test(
      trimmed
    ) ||
    /^(?:ما\s+(?:هي\s+)?القوانين\s+التي\s+(?:استنتجتها|اكتشفتها|استقريتها)|ماذا\s+اكتشفت|أظهر\s+القوانين\s+المستنتجة)/.test(
      trimmed
    )
  ) {
    return {
      mode: 'LAWS_RECALL',
      language: isAr ? 'AR' : 'EN',
      terms: [],
      usesSessionPronouns: false,
      wantsVisualBlueprint: false,
    };
  }

  const wantsVisualBlueprint =
    /\b(?:design|architect|architecture|blueprint|invent|build|create|system|visual|diagram|model|framework|device|prototype)\b/i.test(
      trimmed
    ) || /(?:صمم|صمّم|ابتكر|اخترع|نظام|تصميم|هندسة|نموذج|مخطط)/.test(trimmed);

  // 2. Anaphoric pronoun follow-up ("combine them", "how do they connect?", "اربطهما")
  if (
    /^(?:combine|synthesize|merge|fuse|connect|bridge|compare|blend|compose)\s+(?:them|both|those|these)(?:\s+into\s+.+)?[؟?!.]?$/i.test(
      trimmed
    ) ||
    /^(?:how\s+do\s+(?:they|both|these|those)\s+(?:connect|relate|interact|combine|work\s+together)|what\s+happens\s+(?:when|if)\s+(?:you|we)\s+(?:combine|mix|merge|connect)\s+(?:them|both))[؟?!.]?$/i.test(
      trimmed
    ) ||
    /^(?:design|invent|build|create)\s+(?:a\s+|an\s+)?(?:system|design|tool|concept|model)\s+(?:from|with|combining|using)\s+(?:them|both)[؟?!.]?$/i.test(
      trimmed
    ) ||
    /^(?:اربطهما|ركبهما|ركّبهما|ادمجهما|ادمج\s+بينهما|اربط\s+بينهما|قارن\s+بينهما|كيف\s+يتفاعلان|صمّم\s+نظامًا\s+منهما|صمم\s+نظاما\s+منهما)[؟?!.]?$/.test(
      trimmed
    )
  ) {
    const mode: SelfCompositionMode = wantsVisualBlueprint
      ? 'DESIGN'
      : /\bcompare\b|قارن/i.test(trimmed)
        ? 'COMPARE'
        : 'COMPOSE';
    return {
      mode,
      language: isAr ? 'AR' : 'EN',
      terms: [],
      usesSessionPronouns: true,
      wantsVisualBlueprint: wantsVisualBlueprint || mode === 'COMPOSE',
    };
  }

  // 3. Explicit English multi-concept composition / design / comparison / interaction
  const enPatterns: Array<{ re: RegExp; mode: SelfCompositionMode }> = [
    {
      re: /^(?:design|invent|architect|create|build|compose)\s+(?:a\s+|an\s+|new\s+)?(?:system|design|tool|concept|framework|model|architecture|bridge|synthesis|something)\s+(?:from|combining|merging|fusing|connecting|with|between|using)\s+(.+)$/i,
      mode: 'DESIGN',
    },
    {
      re: /^(?:synthesize|combine|merge|fuse|blend|compose|connect|bridge|link|unify)\s+(.+)$/i,
      mode: wantsVisualBlueprint ? 'DESIGN' : 'COMPOSE',
    },
    {
      re: /^(?:compare|contrast)\s+(.+)$/i,
      mode: 'COMPARE',
    },
    {
      re: /^(?:what\s+happens\s+(?:when|if)\s+(?:you|we)\s+(?:combine|merge|mix|fuse|connect)|how\s+do(?:es)?|what\s+(?:connects|links|bridges)|what\s+is\s+the\s+(?:connection|relationship|link|bridge|synergy|analogy)\s+between)\s+(.+)$/i,
      mode: lower.includes('analogy') ? 'ANALOGY' : 'COMPOSE',
    },
  ];

  for (const { re, mode } of enPatterns) {
    const m = trimmed.match(re);
    if (!m) continue;
    const terms = splitConceptPair(m[1]);
    if (terms.length >= 2) {
      // Avoid hijacking literal arithmetic ("combine 2 and 3")
      if (terms.every((t) => /^\d+(?:\.\d+)?$/.test(t))) return null;
      return {
        mode,
        language: 'EN',
        terms,
        usesSessionPronouns: false,
        wantsVisualBlueprint: wantsVisualBlueprint || mode === 'DESIGN' || mode === 'COMPOSE',
      };
    }
  }

  // 4. Explicit Arabic multi-concept composition / design / comparison / interaction
  const arPatterns: Array<{ re: RegExp; mode: SelfCompositionMode }> = [
    {
      re: /^(?:صمم|صمّم|ابتكر|اخترع|ابنِ|ابني)\s+(?:نظامًا|نظاما|تصميمًا|تصميما|نموذجًا|نموذجا|أداةً|أداة)\s+(?:يجمع(?:\s+بين)?|يربط(?:\s+بين)?|من|بين)\s+(.+)$/,
      mode: 'DESIGN',
    },
    {
      re: /^(?:ركب|ركّب|ادمج|اربط|اجمع|وحد|وحّد|ألّف|الف)\s+(?:بين\s+)?(.+)$/,
      mode: wantsVisualBlueprint ? 'DESIGN' : 'COMPOSE',
    },
    {
      re: /^(?:قارن|وازن)\s+(?:بين\s+)?(.+)$/,
      mode: 'COMPARE',
    },
    {
      re: /^(?:كيف\s+(?:يتفاعل|يرتبط|يجتمع|يتصل)|ما\s+(?:هي\s+)?(?:العلاقة|الصلة|الرابط|التفاعل)\s+بين)\s+(.+)$/,
      mode: 'COMPOSE',
    },
  ];

  for (const { re, mode } of arPatterns) {
    const m = trimmed.match(re);
    if (!m) continue;
    const terms = splitConceptPair(m[1]);
    if (terms.length >= 2) {
      return {
        mode,
        language: 'AR',
        terms,
        usesSessionPronouns: false,
        wantsVisualBlueprint: wantsVisualBlueprint || mode === 'DESIGN' || mode === 'COMPOSE',
      };
    }
  }

  // 5. Natural bare concept pairing (zero-regex): e.g. "water and machine",
  // "light + water", "solar & battery", "الماء والآلة", "ماء مع حديد".
  // Strictly requires short nominal phrases (1-2 content words per side), no
  // sentence-level verbs/clauses, no digits/math operators, and no questions.
  const bareNoPunct = trimmed.endsWith('.') ? trimmed.slice(0, -1).trim() : trimmed;
  let hasDigitOrMath = false;
  let hasClausePunct = false;
  for (let i = 0; i < bareNoPunct.length; i++) {
    const c = bareNoPunct.charCodeAt(i);
    const ch = bareNoPunct[i];
    if (
      (c >= 0x0030 && c <= 0x0039) ||
      (c >= 0x0660 && c <= 0x0669) ||
      ch === '=' || ch === '*' || ch === '/' || ch === '(' || ch === ')'
    ) {
      hasDigitOrMath = true;
      break;
    }
    if (ch === '?' || ch === '؟' || ch === ':' || ch === ';' || ch === ',' || ch === '،') {
      hasClausePunct = true;
      break;
    }
  }

  if (!hasDigitOrMath && !hasClausePunct && bareNoPunct.length >= 5 && bareNoPunct.length <= 64) {
    const EN_CLAUSE_STOP = new Set([
      'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had',
      'do', 'does', 'did', 'can', 'could', 'will', 'would', 'shall', 'should',
      'may', 'might', 'must', 'if', 'then', 'when', 'where', 'why', 'how',
      'what', 'who', 'which', 'that', 'not', 'no', 'never', 'always', 'all',
      'every', 'some', 'read', 'reads', 'wrote', 'writes', 'burned', 'burns',
      'heats', 'heated', 'cools', 'cooled', 'define', 'let', 'compute', 'calculate',
      'prove', 'check', 'explain', 'tell', 'show', 'give', 'find', 'solve',
    ]);
    const AR_CLAUSE_STOP = new Set([
      'هل', 'ما', 'ماذا', 'كيف', 'لماذا', 'متى', 'أين', 'اين', 'من', 'إذا', 'اذا',
      'لو', 'إن', 'ان', 'كان', 'كانت', 'ليس', 'ليست', 'لم', 'لن', 'لا', 'قد',
      'قرأ', 'كتب', 'جاء', 'ذهب', 'فهم', 'علم', 'عرف', 'سخن', 'برد', 'احترق',
    ]);

    const separators = isAr
      ? [' و ', ' مع ', ' + ', ' و']
      : [' and ', ' with ', ' + ', ' & ', ' vs '];

    for (const sep of separators) {
      const idx = isAr
        ? bareNoPunct.indexOf(sep)
        : lower.indexOf(sep);
      if (idx <= 0) continue;
      // Ensure single clean pair (avoid multi-clause chains)
      const secondIdx = isAr
        ? bareNoPunct.indexOf(sep, idx + sep.length)
        : lower.indexOf(sep, idx + sep.length);
      if (secondIdx !== -1) continue;

      const leftRaw = bareNoPunct.slice(0, idx).trim();
      const rightRaw = bareNoPunct.slice(idx + sep.length).trim();
      if (leftRaw.length < 2 || rightRaw.length < 2) continue;

      const leftWords = leftRaw.split(' ').filter(Boolean);
      const rightWords = rightRaw.split(' ').filter(Boolean);
      if (leftWords.length > 2 || rightWords.length > 2) continue;

      if (isAr) {
        const allWords = [...leftWords, ...rightWords];
        if (allWords.some((w) => AR_CLAUSE_STOP.has(stripDiacritics(w)))) continue;
        // Nominal-shape algebra: a two-word side of a bare concept pair
        // must be definite-headed (الماء النقي); an indefinite first word
        // + second word is a verbal clause (دخل زيد), not a concept —
        // situation statements must reach the situation engine.
        const nominalSide = (words: string[]) =>
          words.length === 1 || stripDiacritics(words[0]).startsWith('ال');
        if (!nominalSide(leftWords) || !nominalSide(rightWords)) continue;
        // Attached-و algebra: و is a conjunction proclitic only before a
        // definite noun ال+stem with stem >= 2 letters (والماء، والآلة).
        // والد is فاعل of و-ل-د, not و+الد (stem د, one letter) — a
        // relational fact (علي والد عمر) must reach the relation engine.
        if (sep === ' و') {
          const head = stripDiacritics(rightWords[0]);
          if (!head.startsWith('ال') || head.length < 4) continue;
        }
        return {
          mode: 'COMPOSE',
          language: 'AR',
          terms: [leftRaw, rightRaw],
          usesSessionPronouns: false,
          wantsVisualBlueprint: true,
        };
      } else {
        const allLower = [...leftWords, ...rightWords].map((w) => w.toLowerCase());
        if (allLower.some((w) => EN_CLAUSE_STOP.has(w))) continue;
        // Require purely alphabetic English tokens (allowing hyphenated terms)
        let alphaOk = true;
        for (const w of allLower) {
          for (let j = 0; j < w.length; j++) {
            const cc = w.charCodeAt(j);
            if (!((cc >= 0x0061 && cc <= 0x007a) || cc === 0x002d)) {
              alphaOk = false;
              break;
            }
          }
          if (!alphaOk) break;
        }
        if (!alphaOk) continue;
        return {
          mode: 'COMPOSE',
          language: 'EN',
          terms: [leftRaw, rightRaw],
          usesSessionPronouns: false,
          wantsVisualBlueprint: true,
        };
      }
    }
  }

  return null;
}

// ============================================================================
// 5. MORPHOLOGICAL OPERATOR SELECTION & PARAMETRIC DUAL-POLE SVG BLUEPRINT
// ============================================================================

function selectMorphologicalOperator(
  left: LatticeConceptAtom,
  right: LatticeConceptAtom,
  mode: SelfCompositionMode
): MorphologicalOperatorSpec {
  const sharedMask = left.formBitmask & right.formBitmask;
  const sharedForms = decodeFormsBitmask(sharedMask);

  const preferenceByMode: Record<SelfCompositionMode, VerbFormId[]> = {
    DESIGN: ['VIII', 'X', 'IV', 'II', 'VI', 'III', 'I'],
    COMPOSE: ['VI', 'III', 'VIII', 'IV', 'X', 'II', 'I'],
    COMPARE: ['VI', 'III', 'V', 'II', 'VIII', 'I'],
    ANALOGY: ['III', 'VI', 'V', 'VIII', 'II', 'I'],
    LAWS_RECALL: ['VI', 'VIII', 'IV', 'I'],
  };

  for (const preferred of preferenceByMode[mode]) {
    if (sharedForms.includes(preferred)) {
      return MORPHOLOGICAL_OPERATORS[preferred];
    }
  }
  const unionForms = decodeFormsBitmask(left.formBitmask | right.formBitmask);
  for (const preferred of preferenceByMode[mode]) {
    if (unionForms.includes(preferred)) {
      return MORPHOLOGICAL_OPERATORS[preferred];
    }
  }
  return MORPHOLOGICAL_OPERATORS.VI;
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function regularPolygonPoints(cx: number, cy: number, radius: number, sides: number, rotDeg: number): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const ang = ((rotDeg + (360 * i) / sides) * Math.PI) / 180;
    pts.push(`${(cx + radius * Math.cos(ang)).toFixed(1)},${(cy + radius * Math.sin(ang)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function buildDualPoleBlueprint(params: {
  left: LatticeConceptAtom;
  right: LatticeConceptAtom;
  operator: MorphologicalOperatorSpec;
  couplingScore: number;
  lawFormula: string;
  emergentCapabilities: readonly string[];
  language: 'EN' | 'AR';
}): SelfComposedBlueprint {
  const { left, right, operator, couplingScore, lawFormula, emergentCapabilities, language } = params;
  const pL = Number(BigInt(left.rootPrimeStr) % 360n);
  const pR = Number(BigInt(right.rootPrimeStr) % 360n);
  const hueLeft = (pL * 137) % 360;
  const hueRight = (pR * 137 + 140) % 360;
  const hueBridge = Math.round(((hueLeft + hueRight) / 2) % 360);

  const accentLeftHex = hslToHex(hueLeft, 68, 44);
  const accentRightHex = hslToHex(hueRight, 66, 42);
  const bridgeHex = hslToHex(hueBridge, 60, 40);

  const bitPop = decodeFormsBitmask(left.formBitmask | right.formBitmask).length;
  const symmetryOrder = Math.max(5, Math.min(12, 4 + (bitPop % 8)));

  const leftCx = 96;
  const rightCx = 264;
  const midCx = 180;
  const cy = 110;
  const primitives: SynthesisSvgPrimitive[] = [];

  // Harmonic resonance rings around Left and Right fixed roots
  for (let ring = 1; ring <= 3; ring++) {
    const r = 18 + ring * 15;
    primitives.push({
      shape: 'circle',
      cx: leftCx,
      cy,
      r,
      stroke: accentLeftHex,
      fill: 'none',
      strokeWidth: ring === 1 ? 1.5 : 0.9,
      opacity: 0.45 - ring * 0.1,
    });
    primitives.push({
      shape: 'circle',
      cx: rightCx,
      cy,
      r,
      stroke: accentRightHex,
      fill: 'none',
      strokeWidth: ring === 1 ? 1.5 : 0.9,
      opacity: 0.45 - ring * 0.1,
    });
  }

  // Dual-pole star polygons derived from symmetryOrder
  primitives.push({
    shape: 'polygon',
    points: regularPolygonPoints(leftCx, cy, 42, symmetryOrder, -90),
    stroke: accentLeftHex,
    fill: accentLeftHex,
    strokeWidth: 1.2,
    opacity: 0.14,
  });
  primitives.push({
    shape: 'polygon',
    points: regularPolygonPoints(rightCx, cy, 42, symmetryOrder, 90),
    stroke: accentRightHex,
    fill: accentRightHex,
    strokeWidth: 1.2,
    opacity: 0.14,
  });

  // Central synthesized interference polygon (shared Meet/Join field)
  const centerR = 26 + Math.round(couplingScore * 22);
  primitives.push({
    shape: 'polygon',
    points: regularPolygonPoints(midCx, cy, centerR, symmetryOrder, 0),
    stroke: bridgeHex,
    fill: bridgeHex,
    strokeWidth: 1.6,
    opacity: 0.18,
  });
  primitives.push({
    shape: 'circle',
    cx: midCx,
    cy,
    r: centerR + 10,
    stroke: bridgeHex,
    fill: 'none',
    strokeWidth: 1.1,
    opacity: 0.35,
    dashArray: '4 4',
  });

  // Coupling geodesics connecting left orbit vertices to right orbit vertices via center
  const rayCount = Math.min(6, symmetryOrder);
  for (let i = 0; i < rayCount; i++) {
    const dy = (i - (rayCount - 1) / 2) * 18;
    primitives.push({
      shape: 'path',
      d: `M ${leftCx + 24} ${cy + dy * 0.6} Q ${midCx} ${cy - dy * 1.15} ${rightCx - 24} ${cy + dy * 0.6}`,
      stroke: bridgeHex,
      fill: 'none',
      strokeWidth: 1.15,
      opacity: 0.42,
    });
  }

  // Anchor core circles
  primitives.push({
    shape: 'circle',
    cx: leftCx,
    cy,
    r: 22,
    stroke: accentLeftHex,
    fill: '#ffffff',
    strokeWidth: 2,
    opacity: 0.96,
  });
  primitives.push({
    shape: 'circle',
    cx: rightCx,
    cy,
    r: 22,
    stroke: accentRightHex,
    fill: '#ffffff',
    strokeWidth: 2,
    opacity: 0.96,
  });
  primitives.push({
    shape: 'circle',
    cx: midCx,
    cy,
    r: 18,
    stroke: bridgeHex,
    fill: '#ffffff',
    strokeWidth: 2,
    opacity: 0.98,
  });

  return {
    title:
      language === 'AR'
        ? `تركيب ${left.arabicSurface} ⊕ ${right.arabicSurface}`
        : `${capitalizeWord(left.term)} ⊕ ${capitalizeWord(right.term)}`,
    subtitle:
      language === 'AR'
        ? `${operator.arabicName} (${operator.patternAr}) · تناظر ${symmetryOrder}-أضعاف`
        : `${operator.operatorRoleEn} (${operator.patternAr}) · ${symmetryOrder}-fold harmonic symmetry`,
    leftTerm: language === 'AR' ? left.arabicSurface : capitalizeWord(left.term),
    rightTerm: language === 'AR' ? right.arabicSurface : capitalizeWord(right.term),
    leftRoot: left.root,
    rightRoot: right.root,
    operatorForm: operator.form,
    operatorPatternAr: operator.patternAr,
    operatorArabicLabel: `${operator.arabicName} (${operator.patternAr})`,
    couplingScore,
    symmetryOrder,
    accentLeftHex,
    accentRightHex,
    bridgeHex,
    svgViewBox: '0 0 360 220',
    svgPrimitives: primitives,
    lawFormula,
    emergentCapabilities,
  };
}

// ============================================================================
// 6. CORE ALGEBRAIC COMPOSITION & ORIGINAL PROSE SYNTHESIS
// ============================================================================

function firstCleanSentence(extract: string): string {
  const cleaned = extract.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const sent = cleaned.split(/(?<=[.!?؟])\s+/)[0] ?? cleaned;
  return sent.replace(/[.!?؟]+$/, '').trim();
}

function computeFactorSet(atom: LatticeConceptAtom): Map<string, PrimeLabeledFactor> {
  const m = new Map<string, PrimeLabeledFactor>();
  m.set(atom.rootPrimeStr, {
    label: atom.term,
    arabicLabel: atom.arabicSurface,
    root: atom.root,
    primeStr: atom.rootPrimeStr,
  });
  for (const f of atom.ontologyFactors) m.set(f.primeStr, f);
  for (const f of atom.traitFactors) m.set(f.primeStr, f);
  return m;
}

function extractInteractionInsight(params: {
  snippets: readonly string[];
  leftTerm: string;
  rightTerm: string;
  leftAr: string;
  rightAr: string;
}): { sentence: string | null; keywords: string[] } {
  const stem = (w: string) => {
    const low = stripDiacritics(w).toLowerCase().replace(/^ال/, '').trim();
    return low.length > 4 ? low.replace(/(?:ing|tion|ed|es|s)$/i, '') : low;
  };
  const leftStems = [stem(params.leftTerm), stem(params.leftAr)].filter((s) => s.length >= 3);
  const rightStems = [stem(params.rightTerm), stem(params.rightAr)].filter((s) => s.length >= 3);
  const causalRe =
    /\b(?:react|reacts|reaction|oxidize|oxidation|rust|rusts|corrode|corrosion|steam|heat|thermal|energy|conduct|refract|reflect|absorb|convert|produce|produces|form|forms|generate|generates|cause|causes|enable|enables|combine|combines|power|powers|alloy|dissolve|interact|interaction|catalyst|transform|photosynthesis|hydrolysis)\b|(?:يتفاعل|تفاعل|أكسدة|صدأ|بخار|طاقة|ينتج|تنتج|يولّد|تولّد|يؤدي|تحويل|انكسار|امتصاص)/i;

  let bestSent: string | null = null;
  let bestScore = 0;

  for (const raw of params.snippets) {
    const cleaned = raw
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\[[0-9]+\]/g, '')
      .replace(/\[(?:Wikipedia|Wikidata|OpenAlex|DuckDuckGo)[^\]]*\]/gi, '')
      .replace(/…|\.{3,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 28) continue;

    const sentences = cleaned
      .split(/(?<=[.!?؟])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 28 && s.length <= 320);

    for (const s of sentences) {
      if (/\bdisambiguation\b|^see also|^list of /i.test(s)) continue;
      if (/\b\d+\s+citations?\b/i.test(s) || /·\s*(?:19|20)\d{2}\b/.test(s) || (s.match(/·/g)?.length ?? 0) >= 2) {
        continue;
      }
      const low = stripDiacritics(s).toLowerCase();
      const hitsLeft = leftStems.some((st) => low.includes(st));
      const hitsRight = rightStems.some((st) => low.includes(st));
      const hitsCausal = causalRe.test(s);
      const score = (hitsLeft ? 2.5 : 0) + (hitsRight ? 2.5 : 0) + (hitsLeft && hitsRight ? 3.0 : 0) + (hitsCausal ? 2.5 : 0);
      if (score >= 4.5 && score > bestScore) {
        bestScore = score;
        const trimmedDangling = s
          .replace(/,\s*(?:commonly|often|usually|also|especially|known|called|such\s+as|which|that|where|including|and|or|as|with|in|of|to|for|by|on|at)\.?\s*$/i, '')
          .replace(/\s+(?:commonly|known|called|and|or|the|a|an|of|to|in|for|with|by)\.?\s*$/i, '')
          .trim();
        const normalized = /^[a-z]/.test(trimmedDangling)
          ? trimmedDangling[0].toUpperCase() + trimmedDangling.slice(1)
          : trimmedDangling;
        bestSent = /[.!?؟]$/.test(normalized) ? normalized : `${normalized}.`;
      }
    }
  }

  const keywords: string[] = [];
  if (bestSent) {
    const seen = new Set<string>([
      params.leftTerm.toLowerCase(),
      params.rightTerm.toLowerCase(),
    ]);
    for (const tok of bestSent.split(/[^a-zA-Z\u0600-\u06FF]+/)) {
      const low = tok.toLowerCase();
      if (low.length < 4 || ENGLISH_NOISE_WORDS.has(low) || seen.has(low)) continue;
      seen.add(low);
      keywords.push(tok);
      if (keywords.length >= 4) break;
    }
  }

  return { sentence: bestSent, keywords };
}

export function composeConceptsAlgebraically(params: {
  lattice: RootAlgebraLattice;
  conceptKeys: readonly string[];
  mode: SelfCompositionMode;
  language: 'EN' | 'AR';
  wantsVisualBlueprint?: boolean;
  interactionSnippets?: readonly string[];
  corpus?: LexiconCorpus;
}): SelfCompositionResult | null {
  const atoms = params.conceptKeys
    .map((k) => params.lattice.concepts[k])
    .filter((a): a is LatticeConceptAtom => Boolean(a));

  if (atoms.length < 2) return null;

  const [left, right] = atoms;
  let workLattice = params.lattice;
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const radL = BigInt(left.radicalStr);
  const radR = BigInt(right.radicalStr);

  // 1. Exact BigInt Meet, Join, and Generative Deltas
  const sharedGcd = bigIntGcd(radL, radR);
  let composedLcm = bigIntLcm(radL, radR);
  const deltaLeftToRight = composedLcm / radL; // What right introduces beyond left
  const deltaRightToLeft = composedLcm / radR; // What left introduces beyond right

  // 1B. Real-world Causal Interaction Grounding (fold grounded interaction roots into Join lattice)
  const interaction = extractInteractionInsight({
    snippets: params.interactionSnippets ?? [],
    leftTerm: left.term,
    rightTerm: right.term,
    leftAr: left.arabicSurface,
    rightAr: right.arabicSurface,
  });
  for (const kw of interaction.keywords) {
    const kwSeeds = extractWordSeeds(kw, corpus).seeds;
    const kwRoot =
      kwSeeds[0]?.root && splitRootRadicals(kwSeeds[0].root)
        ? kwSeeds[0].root
        : deriveTriliteralRootFromArabicSurface(kw, corpus).root;
    if (kwRoot && splitRootRadicals(kwRoot)) {
      const alloc = allocateRootPrime(kwRoot, workLattice);
      workLattice = alloc.nextLattice;
      composedLcm = bigIntLcm(composedLcm, alloc.prime);
    }
  }

  const leftFactors = computeFactorSet(left);
  const rightFactors = computeFactorSet(right);

  const sharedLabels: string[] = [];
  const sharedLabelsAr: string[] = [];
  for (const [pStr, fac] of leftFactors.entries()) {
    if (sharedGcd % BigInt(pStr) === 0n && pStr !== '1') {
      sharedLabels.push(fac.label);
      sharedLabelsAr.push(fac.arabicLabel);
    }
  }

  // Unique generative traits from the exact algebraic quotients Δ(L→R) and Δ(R→L)
  const leftUniqueTraits: string[] = [];
  for (const [pStr, fac] of leftFactors.entries()) {
    if (pStr !== left.rootPrimeStr && deltaRightToLeft % BigInt(pStr) === 0n) {
      leftUniqueTraits.push(params.language === 'AR' ? fac.arabicLabel : fac.label);
    }
  }
  const rightUniqueTraits: string[] = [];
  for (const [pStr, fac] of rightFactors.entries()) {
    if (pStr !== right.rootPrimeStr && deltaLeftToRight % BigInt(pStr) === 0n) {
      rightUniqueTraits.push(params.language === 'AR' ? fac.arabicLabel : fac.label);
    }
  }

  // Fallback to informative surface traits if prime-level traits were sparse
  if (leftUniqueTraits.length === 0) {
    leftUniqueTraits.push(
      ...left.properties.slice(0, 3),
      ...left.ontologyFactors.slice(0, 2).map((f) => (params.language === 'AR' ? f.arabicLabel : f.label))
    );
  }
  if (rightUniqueTraits.length === 0) {
    rightUniqueTraits.push(
      ...right.properties.slice(0, 3),
      ...right.ontologyFactors.slice(0, 2).map((f) => (params.language === 'AR' ? f.arabicLabel : f.label))
    );
  }

  // 2. Coupling score = harmonic blend of prime-lattice overlap + morphological bitmask resonance
  const unionSize = new Set([...leftFactors.keys(), ...rightFactors.keys()]).size || 1;
  const primeJaccard = sharedLabels.length / unionSize;
  const sharedMaskCount = decodeFormsBitmask(left.formBitmask & right.formBitmask).length;
  const unionMaskCount = decodeFormsBitmask(left.formBitmask | right.formBitmask).length || 1;
  const morphResonance = sharedMaskCount / unionMaskCount;
  const couplingScore = Number(
    Math.min(0.99, Math.max(0.24, 0.45 * morphResonance + 0.55 * Math.min(1, primeJaccard + 0.35))).toFixed(2)
  );

  // 3. Classical Arabic Morphological Operator Selection + Live FST Conjugation
  const operator = selectMorphologicalOperator(left, right, params.mode);
  const synthesizedForms = [left, right].map((atom) => {
    const paradigm = synthesizeFormParadigm(atom.root, operator.form);
    return {
      term: atom.term,
      root: atom.root,
      past3ms: paradigm?.pastActive.surface ?? atom.arabicSurface,
      masdar: paradigm?.masdar.surface ?? atom.arabicSurface,
      activeParticiple: paradigm?.activeParticiple.surface ?? atom.arabicSurface,
    };
  });

  // 4. Transitive Prime-Factor Discovery across other concepts already in the Session Lattice
  const relatedSessionTerms: string[] = [];
  for (const key of params.lattice.conceptOrder) {
    if (key === left.key || key === right.key) continue;
    const other = params.lattice.concepts[key];
    if (!other) continue;
    const otherRad = BigInt(other.radicalStr);
    if (bigIntGcd(composedLcm, otherRad) > 1n) {
      relatedSessionTerms.push(params.language === 'AR' ? other.arabicSurface : capitalizeWord(other.term));
    }
  }

  // 5. Induce & Persist Reusable Cross-Domain Law
  const existingLaw = params.lattice.laws.find(
    (l) =>
      (l.leftKey === left.key && l.rightKey === right.key) ||
      (l.leftKey === right.key && l.rightKey === left.key)
  );
  const lawId = existingLaw?.id ?? `LAW-${params.lattice.laws.length + 1}`;
  const symbolicFormula = `(${left.root}) ⊕ (${right.root}) ⊢ ${operator.patternAr}(${synthesizedForms[0].masdar}, ${synthesizedForms[1].masdar})`;

  const leftNameEn = capitalizeWord(left.term);
  const rightNameEn = capitalizeWord(right.term);
  const leftTraitsClean = [...new Set(leftUniqueTraits)].slice(0, 3);
  const rightTraitsClean = [...new Set(rightUniqueTraits)].slice(0, 3);
  const sharedCleanEn = [...new Set(sharedLabels)].slice(0, 3);
  const sharedCleanAr = [...new Set(sharedLabelsAr)].slice(0, 3);

  const emergentCapabilities: string[] =
    params.language === 'AR'
      ? [
          `${operator.arabicName}: ${synthesizedForms[0].masdar} (${left.root}) مع ${synthesizedForms[1].masdar} (${right.root})`,
          interaction.sentence
            ? `تفاعل واقعي: ${interaction.sentence.slice(0, 140)}`
            : leftTraitsClean.length > 0 && rightTraitsClean.length > 0
              ? `دمج خصائص (${leftTraitsClean.slice(0, 2).join('، ')}) مع (${rightTraitsClean.slice(0, 2).join('، ')})`
              : `توسيع المجال الجذري من ${left.arabicSurface} إلى ${right.arabicSurface}`,
          sharedCleanAr.length > 0
            ? `الارتكاز على المحور المشترك: ${sharedCleanAr.join('، ')}`
            : `توليد جسر تركيبي جديد بقوة اقتران ${Math.round(couplingScore * 100)}%`,
        ]
      : [
          `${capitalizeWord(operator.operatorRoleEn)} via ${synthesizedForms[0].masdar} (${left.root}) × ${synthesizedForms[1].masdar} (${right.root})`,
          interaction.sentence
            ? `Causal mechanism: ${interaction.sentence.slice(0, 140)}`
            : leftTraitsClean.length > 0 && rightTraitsClean.length > 0
              ? `Pairs ${leftTraitsClean.slice(0, 2).join(' & ')} with ${rightTraitsClean.slice(0, 2).join(' & ')}`
              : `Bridges ${leftNameEn} into ${rightNameEn}'s structural space`,
          sharedCleanEn.length > 0
            ? `Anchored on shared domain core: ${sharedCleanEn.join(', ')}`
            : `Synthesizes a cross-domain bridge at ${Math.round(couplingScore * 100)}% operator resonance`,
        ];

  const inducedLaw: InducedCompositionLaw = {
    id: lawId,
    leftKey: left.key,
    rightKey: right.key,
    leftTerm: left.term,
    rightTerm: right.term,
    leftRoot: left.root,
    rightRoot: right.root,
    sharedPrimeGcdStr: sharedGcd.toString(),
    composedPrimeLcmStr: composedLcm.toString(),
    sharedLabels: sharedCleanEn,
    operatorForm: operator.form,
    operatorPatternAr: operator.patternAr,
    leftFormArabic: synthesizedForms[0].masdar,
    rightFormArabic: synthesizedForms[1].masdar,
    symbolicFormula,
    englishSummary: `${leftNameEn} (${left.root}) ${operator.mechanismVerbEn} ${rightNameEn} (${right.root}) through ${operator.operatorRoleEn}${
      sharedCleanEn.length > 0 ? ` across shared ${sharedCleanEn.slice(0, 2).join(' and ')}` : ''
    }.`,
    arabicSummary: `${left.arabicSurface} (${left.root}) ${operator.mechanismVerbAr} ${right.arabicSurface} (${right.root}) عبر ${operator.operatorRoleAr}${
      sharedCleanAr.length > 0 ? ` على محور مشترك في ${sharedCleanAr.slice(0, 2).join(' و')}` : ''
    }.`,
    interactionSummary: interaction.sentence ?? undefined,
    couplingScore,
    createdAt: Date.now(),
  };

  // 6. Compose Original Multi-Paragraph Intelligence Prose (Zero Hardcoding, Zero Verification Jargon)
  const leftLead = firstCleanSentence(left.extract);
  const rightLead = firstCleanSentence(right.extract);

  let prose: string;
  if (params.language === 'AR') {
    const p1 =
      params.mode === 'COMPARE'
        ? `عند الموازنة الجذرية بين ${left.arabicSurface} (${left.root}) و${right.arabicSurface} (${right.root})، ${
            sharedCleanAr.length > 0
              ? `يلتقيان في محور مشترك هو ${sharedCleanAr.join(' و')}،`
              : `ينتمي كلٌّ منهما إلى فضاء جذري مستقل يتكاملان عبر ${operator.operatorRoleAr}،`
          } بينما يضيف ${left.arabicSurface} بُعد ${leftTraitsClean.slice(0, 2).join(' و') || left.arabicSurface}، ويمدّه ${right.arabicSurface} ببُعد ${rightTraitsClean.slice(0, 2).join(' و') || right.arabicSurface}.`
        : `من خلال التركيب الجذري ذاتي التوليد، ${left.arabicSurface} (${left.root}) ${operator.mechanismVerbAr} ${right.arabicSurface} (${right.root}) عبر صيغة ${operator.arabicName} (${operator.patternAr})، منتجًا اقترانًا بين «${synthesizedForms[0].masdar}» و«${synthesizedForms[1].masdar}».`;

    const p2Base =
      sharedCleanAr.length > 0
        ? `وتحديدًا، ينطلق هذا التركيب من القاسم المشترك (${sharedCleanAr.join('، ')}) ثم يوظف الفرق التوليدي بين الطرفين: إذ يوفّر ${left.arabicSurface} ${
            leftTraitsClean.length > 0 ? leftTraitsClean.join('، ') : 'بنيته الأساسية'
          }، في حين يرفده ${right.arabicSurface} بـ ${
            rightTraitsClean.length > 0 ? rightTraitsClean.join('، ') : 'خصائصه البنيوية'
          }.`
        : `وتحديدًا، يجمع الفضاء التركيبي الجديد بين ${
            leftTraitsClean.length > 0 ? leftTraitsClean.join('، ') : left.arabicSurface
          } من جهة ${left.arabicSurface}، و${
            rightTraitsClean.length > 0 ? rightTraitsClean.join('، ') : right.arabicSurface
          } من جهة ${right.arabicSurface}، بقوة تناغم صرفي تبلغ ${Math.round(couplingScore * 100)}%.`;

    const p2 =
      interaction.sentence && isArabicStr(interaction.sentence)
        ? `${interaction.sentence} ${p2Base}`
        : p2Base;

    const p3Parts: string[] = [];
    if (relatedSessionTerms.length > 0) {
      p3Parts.push(
        `كما يمتد هذا القانون تلقائيًّا ليرتبط بمفاهيم أخرى سبق بذْرها في الجلسة مثل ${relatedSessionTerms.slice(0, 3).join(' و')}.`
      );
    } else {
      p3Parts.push(
        `وقد حُفظ هذا التركيب كقانون جذري قابل لإعادة الاستخدام (${symbolicFormula}) لتغذية أي تفرع أو تصميم لاحق في المحادثة.`
      );
    }
    prose = [p1, p2, p3Parts.join(' ')].join('\n\n');
  } else {
    const openingByMode: Record<SelfCompositionMode, string> = {
      DESIGN: `Synthesizing ${leftNameEn} (${left.root}) and ${rightNameEn} (${right.root}) produces a unified architecture governed by ${operator.operatorRoleEn} (${operator.patternAr}), pairing ${synthesizedForms[0].masdar} with ${synthesizedForms[1].masdar}.`,
      COMPOSE: `${leftNameEn} (${left.root}) ${operator.mechanismVerbEn} ${rightNameEn} (${right.root}) through ${operator.operatorRoleEn} (${operator.patternAr}), uniting ${synthesizedForms[0].masdar} and ${synthesizedForms[1].masdar} into a single compositional space.`,
      COMPARE: `${leftNameEn} (${left.root}) and ${rightNameEn} (${right.root}) ${
        sharedCleanEn.length > 0
          ? `converge around ${sharedCleanEn.slice(0, 2).join(' and ')}`
          : `occupy complementary domains linked through ${operator.operatorRoleEn} (${operator.patternAr})`
      }, while diverging sharply in what each contributes to the other.`,
      ANALOGY: `Viewed through Arabic root algebra, ${leftNameEn} (${left.root}) mirrors ${rightNameEn} (${right.root}) via ${operator.operatorRoleEn} (${operator.patternAr}), mapping ${synthesizedForms[0].masdar} structurally onto ${synthesizedForms[1].masdar}.`,
      LAWS_RECALL: `${leftNameEn} (${left.root}) and ${rightNameEn} (${right.root}) form an induced algebraic law under ${operator.patternAr}.`,
    };

    const p1 = openingByMode[params.mode];

    const formatNaturalListEn = (items: readonly string[]): string => {
      if (items.length <= 1) return items[0] ?? '';
      if (items.length === 2) return `${items[0]} and ${items[1]}`;
      return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
    };

    const detailClauses: string[] = [];
    if (interaction.sentence) {
      detailClauses.push(interaction.sentence);
    }
    if (sharedCleanEn.length > 0) {
      detailClauses.push(
        `At their shared core, both draw on ${formatNaturalListEn(sharedCleanEn)}, giving them a natural structural bridge.`
      );
    }
    if (leftTraitsClean.length > 0 && rightTraitsClean.length > 0) {
      detailClauses.push(
        `Specifically, ${leftNameEn} contributes ${formatNaturalListEn(leftTraitsClean)}, whereas ${rightNameEn} introduces ${formatNaturalListEn(rightTraitsClean)}—creating complementary capabilities neither holds alone.`
      );
    } else if (leftLead && rightLead) {
      detailClauses.push(`Specifically, ${leftLead}, while ${rightLead[0].toLowerCase()}${rightLead.slice(1)}.`);
    }

    const p2 = detailClauses.join(' ');

    const p3 =
      relatedSessionTerms.length > 0
        ? `Within your active knowledge lattice, this composition resonates transitively with ${formatNaturalListEn(relatedSessionTerms.slice(0, 3))} and has been stored as a reusable cross-domain law (${symbolicFormula}).`
        : `This composition has been compiled into your session lattice as a reusable cross-domain law (${symbolicFormula}) with ${Math.round(couplingScore * 100)}% operator resonance, ready to seed further synthesis or designs.`;

    prose = [p1, p2, p3].filter(Boolean).join('\n\n');
  }

  const nextLaws = existingLaw
    ? workLattice.laws.map((l) => (l.id === existingLaw.id ? inducedLaw : l))
    : [...workLattice.laws, inducedLaw];

  const nextLattice: RootAlgebraLattice = {
    ...workLattice,
    laws: nextLaws,
  };

  const blueprint =
    params.wantsVisualBlueprint !== false
      ? buildDualPoleBlueprint({
          left,
          right,
          operator,
          couplingScore,
          lawFormula: symbolicFormula,
          emergentCapabilities,
          language: params.language,
        })
      : undefined;

  return {
    mode: params.mode,
    language: params.language,
    concepts: [left, right],
    sharedGcd,
    composedLcm,
    deltaLeftToRight,
    deltaRightToLeft,
    couplingScore,
    sharedLabels: params.language === 'AR' ? sharedCleanAr : sharedCleanEn,
    leftUniqueTraits: leftTraitsClean,
    rightUniqueTraits: rightTraitsClean,
    operator,
    synthesizedForms,
    inducedLaw,
    relatedSessionTerms,
    prose,
    blueprint,
    nextLattice,
  };
}

export function summarizeInducedLatticeLaws(
  lattice: RootAlgebraLattice,
  language: 'EN' | 'AR'
): string {
  const conceptCount = lattice.conceptOrder.length;
  if (lattice.laws.length === 0) {
    if (conceptCount >= 2) {
      const recent = lattice.conceptOrder
        .slice(-2)
        .map((k) => lattice.concepts[k])
        .filter(Boolean);
      const a = recent[0];
      const b = recent[1];
      return language === 'AR'
        ? `تضم شبكتك الجذرية حاليًّا ${conceptCount} مفاهيم (أحدثها ${a.arabicSurface} و${b.arabicSurface}). يمكنك أن تطلب مباشرةً «اربط ${a.arabicSurface} و${b.arabicSurface}» أو «صمّم نظامًا منهما» لاستقراء أول قانون تركيبي مشترك.`
        : `Your active knowledge lattice currently holds ${conceptCount} seeded concepts (most recently ${capitalizeWord(a.term)} and ${capitalizeWord(b.term)}). Ask to combine or compare them to induce your first cross-domain algebraic law.`;
    }
    return language === 'AR'
      ? `لم تُستنتج قوانين تركيبية بعد. اسأل عن مفهومين أو اطلب مباشرةً «اربط الماء والحديد» لتوليد أول قانون جذري عابر للمجالات.`
      : `No cross-domain laws have been induced yet. Ask about a couple of concepts or say "Combine water and iron" to compose and store your first algebraic law.`;
  }

  const lines = lattice.laws.slice(-6).map((law, i) =>
    language === 'AR'
      ? `${i + 1}. ${law.arabicSummary} (${law.symbolicFormula})`
      : `${i + 1}. ${law.englishSummary} (${law.symbolicFormula})`
  );

  return language === 'AR'
    ? `القوانين الجذرية المستنتجة في جلستك (${lattice.laws.length} قانون عبر ${conceptCount} مفاهيم):\n\n${lines.join('\n')}`
    : `Induced cross-domain laws in your session (${lattice.laws.length} across ${conceptCount} seeded concepts):\n\n${lines.join('\n')}`;
}
