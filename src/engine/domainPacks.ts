import {
  ArabicOntologyPack,
  CrossRootVerbBridge,
  DEFAULT_ARABIC_ONTOLOGY,
  NominalSubsumptionEdge,
} from './arabicOntology';
import { DEFAULT_HORN_RULES, HornRule } from './generalReasoner';
import { DEFAULT_LEXICON, LexiconCorpus, ProperNounEntry, RootEntry } from './lexicon';
import {
  clearLexiconIndexCache,
  getOrBuildLexiconIndex,
  validateOntologyGatekeeper,
} from './lexiconIndex';
import { QuantitativeTriggerRule } from './quantTemporal';
import { encodeFormsBitmask, registerDynamicRootBitmask } from './rootMatrix';
import { sealRuleList } from './ruleCompiler';

export type DomainPackId = 'general' | 'contracts' | 'engineering' | 'physics' | 'biology';

export interface DomainOntologyPack {
  id: DomainPackId;
  name: string;
  arabicName: string;
  description: string;
  version: string;
  roots: RootEntry[];
  properNouns: ProperNounEntry[];
  subsumptions: NominalSubsumptionEdge[];
  verbBridges: CrossRootVerbBridge[];
  hornRules: HornRule[];
  quantRules: QuantitativeTriggerRule[];
}

export const GENERAL_DOMAIN_PACK: DomainOntologyPack = {
  id: 'general',
  name: 'General Classical/MSA Core',
  arabicName: 'النَّوَاةُ الْعَرَبِيَّةُ الْعَامَّةُ',
  description: 'Default 72-root Classical/MSA lexicon, core IS_A/ENTAILS/OPPOSES ontology, and Datalog Horn rules.',
  version: '1.0.0',
  roots: [],
  properNouns: [],
  subsumptions: [],
  verbBridges: [],
  hornRules: [],
  quantRules: [],
};

export const CONTRACTS_DOMAIN_PACK: DomainOntologyPack = {
  id: 'contracts',
  name: 'Contracts & Compliance',
  arabicName: 'الْعُقُودُ وَالِامْتِثَالُ',
  description: 'Contract roots (ع-ق-د, ش-ر-ط, أ-خ-ر, س-ل-م, خ-ص-م, ض-م-ن) with pre-wired deadline & penalty Horn rules.',
  version: '1.0.0',
  roots: [
    { root: 'ع-ق-د', core_meaning: 'contract / bind', jussive_vowel: 'kasra', bitmask10: encodeFormsBitmask(['I', 'II', 'III', 'VII', 'VIII']) },
    { root: 'ش-ر-ط', core_meaning: 'stipulate / condition', jussive_vowel: 'damma', bitmask10: encodeFormsBitmask(['I', 'VIII']) },
    { root: 'أ-خ-ر', core_meaning: 'delay / postpone', jussive_vowel: 'damma', bitmask10: encodeFormsBitmask(['I', 'II', 'V']) },
    { root: 'خ-ص-م', core_meaning: 'deduct / penalty', jussive_vowel: 'kasra', bitmask10: encodeFormsBitmask(['I', 'III', 'VI', 'VIII']) },
    { root: 'ض-م-ن', core_meaning: 'guarantee / warrant', verb_class: 'fa3ila', jussive_vowel: 'fatha', bitmask10: encodeFormsBitmask(['I', 'II', 'V']) },
    { root: 'و-ج-ب', core_meaning: 'become due / obligate', jussive_vowel: 'kasra', bitmask10: encodeFormsBitmask(['I', 'IV', 'X']) },
    { root: 'غ-ر-م', core_meaning: 'fine / penalty', verb_class: 'fa3ila', jussive_vowel: 'fatha', bitmask10: encodeFormsBitmask(['I', 'II', 'IV']) },
    { root: 'ف-س-خ', core_meaning: 'terminate / rescind', jussive_vowel: 'fatha', bitmask10: encodeFormsBitmask(['I', 'VII']) },
    { root: 'ل-ز-م', core_meaning: 'obligate / adhere', verb_class: 'fa3ila', jussive_vowel: 'fatha', bitmask10: encodeFormsBitmask(['I', 'IV', 'VIII']) },
  ],
  properNouns: [
    { surface: 'مُقَاوِل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-و-ل', gloss: 'Contractor', category: 'common' },
    { surface: 'عَقْد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-ق-د', gloss: 'Contract', category: 'common' },
    { surface: 'شَرْط', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ر-ط', gloss: 'Clause/Condition', category: 'common' },
    { surface: 'خَصْم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'خ-ص-م', gloss: 'Deduction/Penalty', category: 'common' },
    { surface: 'ضَمَان', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ض-م-ن', gloss: 'Warranty', category: 'common' },
    { surface: 'تَسْلِيم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ل-م', gloss: 'Delivery', category: 'common' },
    { surface: 'مُدَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'م-د-د', gloss: 'Duration', category: 'common' },
    { surface: 'غَرَامَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'غ-ر-م', gloss: 'Fine', category: 'common' },
  ],
  subsumptions: [
    { id: 'CTR-SUB-1', childArabic: 'مُقَاوِل', parentArabic: 'إِنْسَان', childGloss: 'contractor', parentGloss: 'human' },
    { id: 'CTR-SUB-2', childArabic: 'عَقْد', parentArabic: 'مَكْتُوب', childGloss: 'contract', parentGloss: 'written_work' },
    { id: 'CTR-SUB-3', childArabic: 'شَرْط', parentArabic: 'حُكْم', childGloss: 'clause', parentGloss: 'ruling' },
    { id: 'CTR-SUB-4', childArabic: 'خَصْم', parentArabic: 'أَثَر', childGloss: 'deduction', parentGloss: 'artifact' },
    { id: 'CTR-SUB-5', childArabic: 'ضَمَان', parentArabic: 'حُكْم', childGloss: 'warranty', parentGloss: 'ruling' },
  ],
  verbBridges: [
    {
      id: 'CTR-E1',
      kind: 'ENTAILS',
      fromRoot: 'أ-خ-ر',
      toRoot: 'خ-ص-م',
      name: 'Delay Triggers Penalty Deduction',
      description: 'Delaying contractual execution entails a penalty deduction.',
      formalNotation: 'أ-خ-ر(?X, ?Y) ⇒ خ-ص-م(?X, ?Y)',
    },
    {
      id: 'CTR-O1',
      kind: 'OPPOSES',
      fromRoot: 'ف-س-خ',
      toRoot: 'ض-م-ن',
      name: 'Termination Opposes Active Warranty',
      description: 'Rescinding a contract opposes active guarantee enforcement on the same object.',
      formalNotation: 'ف-س-خ(?X, ?Y) ⊥ ض-م-ن(?X, ?Y)',
    },
  ],
  hornRules: [
    {
      id: 'CTR-R1',
      name: 'Contract Delay Penalty Obligation',
      kind: 'implication',
      enabled: true,
      premiseRoot: 'أ-خ-ر',
      consequentRoot: 'و-ج-ب',
      consequentConstantSubject: 'الْخَصْمُ',
      description: 'When a contractor delays delivery (تَأَخَّرَ الْمُقَاوِلُ), a penalty deduction becomes due (وَجَبَ الْخَصْمُ).',
      formalNotation: 'Fact(أ-خ-ر, ?X) ⇒ Entails(و-ج-ب, الْخَصْمُ)',
      source: 'domain_pack',
      arabicRule: 'إِذَا تَأَخَّرَ الْمُقَاوِلُ وَجَبَ الْخَصْمُ',
    },
  ],
  quantRules: [
    {
      id: 'CTR-Q1',
      name: 'Contract Duration Deadline (> 30 days)',
      entityKey: 'مده',
      operator: '>',
      thresholdValue: '30',
      consequentArabic: 'وَجَبَ الْخَصْمُ التَّعَاقُدِيُّ',
      consequentEnglish: 'Contractual delay penalty deduction is triggered (duration > 30 days).',
      source: 'domain_pack',
    },
  ],
};

export const ENGINEERING_DOMAIN_PACK: DomainOntologyPack = {
  id: 'engineering',
  name: 'Engineering & BOQ Specs',
  arabicName: 'الْهَنْدَسَةُ وَجَدَاوِلُ الْكَمِّيَّاتِ',
  description: 'Engineering & BOQ roots (و-ص-ف/مُوَاصَفَات, ك-م-ي, س-ع-ر, ط-ب-ق/مُطَابِق, و-ر-د/تَوْرِيد, ف-ح-ص) with compliance & budget-threshold rules.',
  version: '1.0.0',
  roots: [
    { root: 'ك-م-ي', core_meaning: 'quantity / BOQ amount', jussive_vowel: 'kasra', bitmask10: encodeFormsBitmask(['I', 'II']) },
    { root: 'س-ع-ر', core_meaning: 'price / unit rate', jussive_vowel: 'fatha', bitmask10: encodeFormsBitmask(['I', 'II']) },
    { root: 'ط-ب-ق', core_meaning: 'comply / match spec', jussive_vowel: 'kasra', bitmask10: encodeFormsBitmask(['I', 'II', 'III', 'VII']) },
    { root: 'و-ر-د', core_meaning: 'supply / deliver material', jussive_vowel: 'kasra', bitmask10: encodeFormsBitmask(['I', 'II', 'IV', 'X']) },
    { root: 'ف-ح-ص', core_meaning: 'inspect / test compliance', jussive_vowel: 'fatha', bitmask10: encodeFormsBitmask(['I', 'VIII']) },
    { root: 'ر-ف-ض', core_meaning: 'reject / fail spec', jussive_vowel: 'damma', bitmask10: encodeFormsBitmask(['I', 'VII']) },
    { root: 'ع-م-د', core_meaning: 'approve / certify', jussive_vowel: 'kasra', bitmask10: encodeFormsBitmask(['I', 'VIII']) },
    { root: 'ن-ف-ذ', core_meaning: 'execute / construct', jussive_vowel: 'damma', bitmask10: encodeFormsBitmask(['I', 'II', 'IV']) },
  ],
  properNouns: [
    { surface: 'مُوَاصَفَات', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'و-ص-ف', gloss: 'Specifications', category: 'common' },
    { surface: 'كَمِّيَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ك-م-ي', gloss: 'Quantity (BOQ)', category: 'common' },
    { surface: 'سِعْر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ع-ر', gloss: 'Price/Rate', category: 'common' },
    { surface: 'مُطَابِق', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ب-ق', gloss: 'Compliant (M)', category: 'common' },
    { surface: 'مُطَابِقَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ب-ق', gloss: 'Compliant (F)', category: 'common' },
    { surface: 'تَوْرِيد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'و-ر-د', gloss: 'Supply', category: 'common' },
    { surface: 'فَحْص', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ف-ح-ص', gloss: 'Inspection', category: 'common' },
    { surface: 'تَصْمِيم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ص-م-م', gloss: 'Design', category: 'common' },
    { surface: 'تَنْفِيذ', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-ف-ذ', gloss: 'Execution', category: 'common' },
    { surface: 'مَشْرُوع', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ر-ع', gloss: 'Project', category: 'common' },
  ],
  subsumptions: [
    { id: 'ENG-SUB-1', childArabic: 'مُوَاصَفَات', parentArabic: 'مَكْتُوب', childGloss: 'specifications', parentGloss: 'written_work' },
    { id: 'ENG-SUB-2', childArabic: 'تَوْرِيد', parentArabic: 'أَثَر', childGloss: 'supply', parentGloss: 'artifact' },
    { id: 'ENG-SUB-3', childArabic: 'فَحْص', parentArabic: 'عِلْم', childGloss: 'inspection', parentGloss: 'knowledge' },
    { id: 'ENG-SUB-4', childArabic: 'سِعْر', parentArabic: 'أَثَر', childGloss: 'price', parentGloss: 'artifact' },
  ],
  verbBridges: [
    {
      id: 'ENG-E1',
      kind: 'ENTAILS',
      fromRoot: 'و-ر-د',
      toRoot: 'ف-ح-ص',
      name: 'Supply Requires Inspection',
      description: 'Supplying BOQ materials entails mandatory compliance inspection.',
      formalNotation: 'و-ر-د(?X, ?Y) ⇒ ف-ح-ص(?X, ?Y)',
    },
    {
      id: 'ENG-O1',
      kind: 'OPPOSES',
      fromRoot: 'ط-ب-ق',
      toRoot: 'ر-ف-ض',
      name: 'Spec Compliance Opposes Rejection',
      description: 'Spec-compliant deliverables cannot simultaneously be rejected.',
      formalNotation: 'ط-ب-ق(?X, ?Y) ⊥ ر-ف-ض(?X, ?Y)',
    },
  ],
  hornRules: [
    {
      id: 'ENG-R1',
      name: 'BOQ Supply Triggers Inspection',
      kind: 'implication',
      enabled: true,
      premiseRoot: 'و-ر-د',
      consequentRoot: 'ف-ح-ص',
      description: 'Any verified BOQ supply action requires technical inspection.',
      formalNotation: 'Fact(و-ر-د, ?X, ?Y) ⇒ Entails(ف-ح-ص, ?X, ?Y)',
      source: 'domain_pack',
      arabicRule: 'إِذَا وَرَدَ الْمُقَاوِلُ التَّوْرِيدَ فَحَصَهُ',
    },
  ],
  quantRules: [
    {
      id: 'ENG-Q1',
      name: 'BOQ Budget Threshold (> 500)',
      entityKey: 'سعر',
      operator: '>',
      thresholdValue: '500',
      consequentArabic: 'وَجَبَ الْفَحْصُ وَالِاعْتِمَادُ الْهَنْدَسِيُّ',
      consequentEnglish: 'Budget threshold exceeded (> 500): mandatory engineering inspection & approval required.',
      source: 'domain_pack',
    },
  ],
};

export const PHYSICS_DOMAIN_PACK: DomainOntologyPack = {
  id: 'physics',
  name: 'Physics & Hydrostatics',
  arabicName: 'الْفِيزْيَاءُ وَتَوَازُنُ السَّوَائِلِ',
  description: 'Opt-in Archimedes buoyancy and density-comparison axioms with verified physical constants.',
  version: '1.0.0',
  roots: [],
  properNouns: [],
  subsumptions: [],
  verbBridges: [],
  hornRules: [],
  quantRules: [],
};

export const BIOLOGY_DOMAIN_PACK: DomainOntologyPack = {
  id: 'biology',
  name: 'Biology & Defeasible Taxonomy',
  arabicName: 'عِلْمُ الْأَحْيَاءِ وَالتَّصْنِيفُ الِاسْتِثْنَائِيُّ',
  description: 'Opt-in defeasible biological taxonomy with s(CASP) defaults and specificity exceptions.',
  version: '1.0.0',
  roots: [],
  properNouns: [],
  subsumptions: [],
  verbBridges: [],
  hornRules: [],
  quantRules: [],
};

export const DOMAIN_PACK_CATALOG: Record<DomainPackId, DomainOntologyPack> = {
  general: GENERAL_DOMAIN_PACK,
  contracts: CONTRACTS_DOMAIN_PACK,
  engineering: ENGINEERING_DOMAIN_PACK,
  physics: PHYSICS_DOMAIN_PACK,
  biology: BIOLOGY_DOMAIN_PACK,
};

export interface ApplyDomainPacksResult {
  valid: boolean;
  activePacks: DomainPackId[];
  corpus: LexiconCorpus;
  ontology: ArabicOntologyPack;
  rules: HornRule[];
  quantRules: QuantitativeTriggerRule[];
  errors: string[];
}

/**
 * Composes one or more swappable Domain Ontology Packs onto the Classical Arabic core,
 * validates the composed ontology through the Cycle & Contradiction Gatekeeper, seals
 * all pre-wired Horn rules with SHA-256, and warms the O(1) consonant-skeleton index.
 */
export async function applyDomainPacks(
  packIds: DomainPackId[],
  baseCorpus: LexiconCorpus = DEFAULT_LEXICON,
  baseOntology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  existingUserRules: HornRule[] = []
): Promise<ApplyDomainPacksResult> {
  const normalizedIds: DomainPackId[] = Array.from(
    new Set<DomainPackId>(['general', ...packIds.filter((id) => id in DOMAIN_PACK_CATALOG)])
  );

  const mergedRoots = [...baseCorpus.roots];
  const rootSet = new Set(mergedRoots.map((r) => r.root));
  const mergedProper = [...baseCorpus.proper_nouns];
  const properSet = new Set(mergedProper.map((p) => p.surface));
  const mergedSubsumptions = [...baseOntology.subsumptions];
  const subSet = new Set(mergedSubsumptions.map((s) => `${s.childArabic}|${s.parentArabic}`));
  const mergedBridges = [...baseOntology.verbBridges];
  const bridgeSet = new Set(mergedBridges.map((b) => `${b.kind}|${b.fromRoot}|${b.toRoot}`));
  const packHornRules: HornRule[] = [];
  const packQuantRules: QuantitativeTriggerRule[] = [];

  for (const id of normalizedIds) {
    const pack = DOMAIN_PACK_CATALOG[id];
    for (const r of pack.roots) {
      if (!rootSet.has(r.root)) {
        rootSet.add(r.root);
        mergedRoots.push(r);
        if (typeof r.bitmask10 === 'number') {
          registerDynamicRootBitmask(r.root, r.bitmask10);
        }
      }
    }
    for (const pn of pack.properNouns) {
      if (!properSet.has(pn.surface)) {
        properSet.add(pn.surface);
        mergedProper.push(pn);
      }
    }
    for (const sub of pack.subsumptions) {
      const k = `${sub.childArabic}|${sub.parentArabic}`;
      if (!subSet.has(k)) {
        subSet.add(k);
        mergedSubsumptions.push(sub);
      }
    }
    for (const br of pack.verbBridges) {
      const k = `${br.kind}|${br.fromRoot}|${br.toRoot}`;
      if (!bridgeSet.has(k)) {
        bridgeSet.add(k);
        mergedBridges.push(br);
      }
    }
    packHornRules.push(...pack.hornRules);
    packQuantRules.push(...pack.quantRules);
  }

  const packNames = normalizedIds
    .filter((id) => id !== 'general')
    .map((id) => DOMAIN_PACK_CATALOG[id].name);

  const nextOntology: ArabicOntologyPack = {
    ...baseOntology,
    name:
      packNames.length > 0
        ? `Mīzān Core + ${packNames.join(' + ')}`
        : DEFAULT_ARABIC_ONTOLOGY.name,
    subsumptions: mergedSubsumptions,
    verbBridges: mergedBridges,
  };

  // Validate composed ontology via Cycle & Contradiction Gatekeeper
  const gate = validateOntologyGatekeeper(nextOntology);
  if (!gate.valid) {
    return {
      valid: false,
      activePacks: ['general'],
      corpus: baseCorpus,
      ontology: baseOntology,
      rules: await sealRuleList(DEFAULT_HORN_RULES),
      quantRules: [],
      errors: gate.errors,
    };
  }

  const nextCorpus: LexiconCorpus = {
    ...baseCorpus,
    roots: mergedRoots,
    proper_nouns: mergedProper,
  };

  // Warm O(1) index for new domain roots
  clearLexiconIndexCache();
  getOrBuildLexiconIndex(nextCorpus);

  const sealedBase = await sealRuleList([...DEFAULT_HORN_RULES, ...packHornRules]);
  const preservedUserRules = existingUserRules.filter(
    (r) => r.source === 'self_taught' || r.source === 'arabic_conditional' || r.source === 'visual_builder'
  );

  return {
    valid: true,
    activePacks: normalizedIds,
    corpus: nextCorpus,
    ontology: nextOntology,
    rules: [...sealedBase, ...preservedUserRules],
    quantRules: packQuantRules,
    errors: [],
  };
}

export function exportDomainPackJson(packId: DomainPackId): string {
  return JSON.stringify(DOMAIN_PACK_CATALOG[packId], null, 2);
}
