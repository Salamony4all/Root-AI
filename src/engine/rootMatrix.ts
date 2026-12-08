import { VerbFormId } from './phonology';

export const ALL_VERB_FORMS: ReadonlyArray<VerbFormId> = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
];

export const FORM_BIT: Readonly<Record<VerbFormId, number>> = {
  I: 1 << 0,
  II: 1 << 1,
  III: 1 << 2,
  IV: 1 << 3,
  V: 1 << 4,
  VI: 1 << 5,
  VII: 1 << 6,
  VIII: 1 << 7,
  IX: 1 << 8,
  X: 1 << 9,
};

export function encodeFormsBitmask(forms: ReadonlyArray<VerbFormId>): number {
  let mask = 0;
  for (const f of forms) {
    mask |= FORM_BIT[f];
  }
  return mask;
}

export function decodeFormsBitmask(mask: number): VerbFormId[] {
  return ALL_VERB_FORMS.filter((f) => (mask & FORM_BIT[f]) !== 0);
}

export function formatBitmaskBinary(mask: number): string {
  return mask.toString(2).padStart(10, '0');
}

export interface RootMatrixEntry {
  root: string;
  /** 10-bit Form I–X compatibility bitmask (bit 0 = Form I ... bit 9 = Form X) */
  formBitmask: number;
  domainTags: string[];
  notes?: string;
}

function entry(
  root: string,
  allowed: ReadonlyArray<VerbFormId>,
  domainTags: string[],
  notes?: string
): RootMatrixEntry {
  return {
    root,
    formBitmask: encodeFormsBitmask(allowed),
    domainTags,
    notes,
  };
}

/**
 * 10-bit Root-Pattern Compatibility Bitmask Matrix covering all 71 Classical/MSA
 * seed roots in Mīzān. Prevents morphological over-generation BEFORE Tropical scoring.
 */
export const ROOT_COMPATIBILITY_MATRIX: ReadonlyArray<RootMatrixEntry> = [
  // Core 8 roots
  entry('ض-ر-ب', ['I', 'II', 'III', 'IV', 'VI', 'VIII'], ['physical_action', 'contact'], 'Blocks V/VII/IX/X'),
  entry('ك-ت-ب', ['I', 'II', 'III', 'IV', 'VI', 'VIII', 'X'], ['writing', 'cognition', 'artifact'], 'Permits I,II,III,IV,VI,VIII,X; blocks V,VII,IX'),
  entry('ط-ل-ب', ['I', 'II', 'III', 'V', 'VIII'], ['volition', 'education'], 'Blocks IV/VI/VII/IX/X'),
  entry('د-ر-س', ['I', 'II', 'III', 'VI', 'VII'], ['education', 'cognition'], 'Blocks IV/V/VIII/IX/X'),
  entry('س-ل-م', ['I', 'II', 'III', 'IV', 'V', 'VI', 'VIII', 'X'], ['peace', 'ethics', 'submission'], 'Blocks VII/IX'),
  entry('ف-ل-ق', ['I', 'II', 'V', 'VII'], ['nature', 'splitting'], 'Blocks III/IV/VI/VIII/IX/X'),
  entry('ع-ل-م', ['I', 'II', 'IV', 'V', 'VI', 'X'], ['cognition', 'knowledge', 'epistemic'], 'Blocks III/VII/VIII/IX'),
  entry('أ-ذ-ى', ['I', 'IV', 'V'], ['harm', 'ethics'], 'Blocks II/III/VI/VII/VIII/IX/X'),

  // Hollow roots (أجوف)
  entry('ق-و-ل', ['I', 'II', 'III', 'V', 'VI'], ['speech', 'communication'], 'Blocks IV/VII/VIII/IX/X'),
  entry('ك-و-ن', ['I', 'II', 'V', 'X'], ['existence', 'copula', 'ontology'], 'Blocks III/IV/VI/VII/VIII/IX'),
  entry('ب-ي-ع', ['I', 'III', 'VI', 'VII', 'VIII'], ['commerce', 'transaction'], 'Blocks II/IV/V/IX/X'),
  entry('ق-و-م', ['I', 'II', 'III', 'IV', 'V', 'X'], ['posture', 'establishment'], 'Blocks VI/VII/VIII/IX'),
  entry('ع-و-د', ['I', 'II', 'III', 'IV', 'V', 'VIII', 'X'], ['motion', 'recurrence'], 'Blocks VI/VII/IX'),
  entry('س-ي-ر', ['I', 'II', 'III', 'IV'], ['motion', 'travel'], 'Blocks V/VI/VII/VIII/IX/X'),
  entry('ز-و-ر', ['I', 'II', 'III', 'VI', 'VIII'], ['social', 'motion'], 'Blocks IV/V/VII/IX/X'),
  entry('ن-و-م', ['I', 'II', 'IV', 'VI'], ['state', 'biology'], 'Blocks III/V/VII/VIII/IX/X'),
  entry('خ-و-ف', ['I', 'II', 'V'], ['emotion', 'cognition'], 'Blocks III/IV/VI/VII/VIII/IX/X'),

  // Defective roots (ناقص)
  entry('د-ع-و', ['I', 'III', 'VI', 'VIII', 'X'], ['speech', 'social'], 'Blocks II/IV/V/VII/IX'),
  entry('ر-م-ي', ['I', 'III', 'VI', 'VIII'], ['physical_action', 'motion'], 'Blocks II/IV/V/VII/IX/X'),
  entry('م-ش-ي', ['I', 'II', 'III', 'IV', 'V', 'VI'], ['motion'], 'Blocks VII/VIII/IX/X'),
  entry('ب-ن-ي', ['I', 'II', 'V', 'VII', 'VIII'], ['construction', 'artifact', 'synthesis'], 'Blocks III/IV/VI/IX/X'),
  entry('ه-د-ي', ['I', 'III', 'IV', 'VI', 'VIII', 'X'], ['guidance', 'ethics'], 'Blocks II/V/VII/IX'),
  entry('ج-ر-ي', ['I', 'III', 'IV'], ['motion', 'process'], 'Blocks II/V/VI/VII/VIII/IX/X'),
  entry('ق-ض-ي', ['I', 'III', 'V', 'VI', 'VII', 'VIII'], ['law', 'governance'], 'Blocks II/IV/IX/X'),
  entry('ل-ق-ي', ['I', 'II', 'III', 'IV', 'V', 'VI', 'VIII', 'X'], ['social', 'event'], 'Blocks VII/IX'),

  // Assimilated roots (مثال)
  entry('و-ص-ل', ['I', 'II', 'III', 'IV', 'V', 'VI', 'VIII'], ['motion', 'connection'], 'Blocks VII/IX/X'),
  entry('و-ج-د', ['I', 'IV', 'V', 'VI'], ['existence', 'spatial', 'discovery'], 'Blocks II/III/VII/VIII/IX/X'),
  entry('و-ض-ع', ['I', 'II', 'III', 'VI', 'VIII'], ['spatial', 'placement'], 'Blocks IV/V/VII/IX/X'),
  entry('و-ق-ف', ['I', 'II', 'III', 'IV', 'V', 'X'], ['posture', 'spatial'], 'Blocks VI/VII/VIII/IX'),
  entry('و-ع-د', ['I', 'III', 'IV', 'V', 'VI', 'VIII'], ['speech', 'commitment'], 'Blocks II/VII/IX/X'),
  entry('و-ل-د', ['I', 'II', 'IV', 'V', 'VI'], ['biology', 'generation'], 'Blocks III/VII/VIII/IX/X'),
  entry('و-ص-ف', ['I', 'VIII'], ['speech', 'attribute'], 'Blocks II/III/IV/V/VI/VII/IX/X'),

  // Doubled roots (مضعّف)
  entry('م-د-د', ['I', 'II', 'III', 'IV', 'V', 'VIII', 'X'], ['spatial', 'extension'], 'Blocks VI/VII/IX'),
  entry('ع-د-د', ['I', 'II', 'IV', 'V', 'VIII', 'X'], ['quantity', 'preparation'], 'Blocks III/VI/VII/IX'),
  entry('ر-د-د', ['I', 'II', 'III', 'V', 'VI', 'VIII', 'X'], ['speech', 'return'], 'Blocks IV/VII/IX'),
  entry('ح-ق-ق', ['I', 'II', 'V', 'X'], ['truth', 'epistemic', 'verification'], 'Blocks III/IV/VI/VII/VIII/IX'),
  entry('ظ-ن-ن', ['I', 'IV', 'VIII'], ['cognition', 'epistemic'], 'Blocks II/III/V/VI/VII/IX/X'),
  entry('م-ر-ر', ['I', 'II', 'IV', 'X'], ['motion', 'time'], 'Blocks III/V/VI/VII/VIII/IX'),
  entry('ج-د-د', ['I', 'II', 'V', 'X'], ['attribute', 'renewal'], 'Blocks III/IV/VI/VII/VIII/IX'),

  // Sound Classical/MSA roots (سالم & مهموز)
  entry('ج-ه-د', ['I', 'III', 'IV', 'VIII'], ['effort', 'cognition', 'education'], 'Permits Form VIII اِجْتَهَدَ/مُجْتَهِد'),
  entry('ن-ص-ر', ['I', 'III', 'V', 'VI', 'VIII', 'X'], ['assistance', 'ethics'], 'Blocks II/IV/VII/IX'),
  entry('ف-ت-ح', ['I', 'II', 'III', 'V', 'VII', 'VIII', 'X'], ['physical_action', 'beginning'], 'Blocks IV/VI/IX'),
  entry('س-م-ع', ['I', 'II', 'IV', 'V', 'VIII', 'X'], ['perception', 'cognition'], 'Blocks III/VI/VII/IX'),
  entry('ق-ر-أ', ['I', 'IV', 'X'], ['reading', 'cognition', 'education'], 'Blocks II/III/V/VI/VII/VIII/IX'),
  entry('ذ-ه-ب', ['I', 'II', 'IV'], ['motion'], 'Blocks III/V/VI/VII/VIII/IX/X'),
  entry('ر-ج-ع', ['I', 'II', 'III', 'IV', 'V', 'VI', 'VIII', 'X'], ['motion', 'return'], 'Blocks VII/IX'),
  entry('أ-خ-ذ', ['I', 'III', 'VIII'], ['transfer', 'possession'], 'Blocks II/IV/V/VI/VII/IX/X'),
  entry('ع-م-ل', ['I', 'II', 'III', 'IV', 'VI', 'VIII', 'X'], ['action', 'work'], 'Blocks V/VII/IX'),
  entry('ح-ك-م', ['I', 'II', 'III', 'IV', 'V', 'VI', 'VIII', 'X'], ['law', 'governance', 'epistemic'], 'Blocks VII/IX'),
  entry('ش-ه-د', ['I', 'III', 'IV', 'V', 'VIII', 'X'], ['perception', 'law', 'verification'], 'Blocks II/VI/VII/IX'),
  entry('خ-ر-ج', ['I', 'II', 'IV', 'V', 'X'], ['motion', 'extraction'], 'Permits Form X اِسْتَخْرَجَ'),
  entry('د-خ-ل', ['I', 'II', 'III', 'IV', 'V', 'VI'], ['motion', 'spatial'], 'Blocks VII/VIII/IX/X'),
  entry('ج-ل-س', ['I', 'III', 'IV'], ['posture', 'social'], 'Blocks II/V/VI/VII/VIII/IX/X'),
  entry('ف-ه-م', ['I', 'II', 'IV', 'V', 'VI', 'X'], ['cognition', 'epistemic'], 'Blocks III/VII/VIII/IX'),
  entry('ش-ر-ح', ['I', 'II', 'VII'], ['speech', 'education'], 'Blocks III/IV/V/VI/VIII/IX/X'),
  entry('ن-ظ-ر', ['I', 'III', 'IV', 'V', 'VI', 'VIII'], ['perception', 'cognition'], 'Blocks II/VII/IX/X'),
  entry('ح-ف-ظ', ['I', 'II', 'III', 'V', 'VIII', 'X'], ['cognition', 'memory'], 'Blocks IV/VI/VII/IX'),
  entry('ك-ر-م', ['I', 'II', 'IV', 'V', 'VI'], ['ethics', 'attribute'], 'Blocks III/VII/VIII/IX/X'),
  entry('ك-ب-ر', ['I', 'II', 'III', 'IV', 'V', 'VI', 'X'], ['attribute', 'scale'], 'Blocks VII/VIII/IX'),
  entry('ع-ظ-م', ['I', 'II', 'IV', 'V', 'VI', 'X'], ['attribute', 'scale'], 'Blocks III/VII/VIII/IX'),
  entry('ص-د-ق', ['I', 'II', 'III', 'IV', 'V', 'VI'], ['truth', 'ethics', 'speech'], 'Blocks VII/VIII/IX/X'),
  entry('ع-د-ل', ['I', 'II', 'III', 'V', 'VI', 'VIII'], ['law', 'ethics'], 'Blocks IV/VII/IX/X'),
  entry('ن-ج-ح', ['I', 'II', 'IV'], ['achievement', 'education'], 'Blocks III/V/VI/VII/VIII/IX/X'),
  entry('ر-س-ل', ['I', 'III', 'IV', 'V', 'VI'], ['communication', 'transfer'], 'Blocks II/VII/VIII/IX/X'),
  entry('ق-ب-ل', ['I', 'II', 'III', 'IV', 'V', 'VI', 'VIII', 'X'], ['reception', 'social'], 'Blocks VII/IX'),
  entry('ح-س-ن', ['I', 'II', 'IV', 'V', 'X'], ['ethics', 'attribute'], 'Blocks III/VI/VII/VIII/IX'),
  entry('ح-م-ر', ['I', 'II', 'IV', 'IX'], ['color', 'attribute'], 'Color root: permits Form IX اِحْمَرَّ'),
  entry('ك-س-ر', ['I', 'II', 'V', 'VII'], ['physical_action', 'change_of_state'], 'Permits Form VII اِنْكَسَرَ'),
  entry('م-ل-ك', ['I', 'II', 'IV', 'V', 'VIII'], ['possession', 'commerce'], 'Blocks III/VI/VII/IX/X'),
  entry('ك-ذ-ب', ['I', 'II', 'IV', 'V'], ['falsehood', 'ethics', 'speech'], 'Blocks III/VI/VII/VIII/IX/X'),
  entry('ظ-ل-م', ['I', 'IV', 'V', 'VI', 'VIII'], ['oppression', 'ethics'], 'Blocks II/III/VII/IX/X'),
  // Deterministic tool roots (math / audit / web)
  entry('ح-س-ب', ['I', 'II', 'III', 'V', 'VIII'], ['computation', 'quantity'], 'Used for deterministic arithmetic'),
  entry('ف-ح-ص', ['I', 'V', 'VII'], ['verification', 'inspection'], 'Used for deterministic tests & audits'),
  entry('ن-ق-ل', ['I', 'II', 'V', 'VI', 'VIII'], ['transfer', 'source'], 'Used for Web SOT grounding'),
];

const MATRIX_BY_ROOT = new Map<string, RootMatrixEntry>(
  ROOT_COMPATIBILITY_MATRIX.map((item) => [item.root, item])
);

const DYNAMIC_BITMASK_OVERRIDES = new Map<string, RootMatrixEntry>();

/** Default conservative bitmask for dynamically uploaded user roots (Forms I, II, IV, VIII, X). */
const DEFAULT_DYNAMIC_BITMASK = encodeFormsBitmask(['I', 'II', 'IV', 'VIII', 'X']);

export function registerDynamicRootBitmask(
  root: string,
  formBitmask: number,
  domainTags: string[] = ['bulk_pack'],
  notes?: string
): void {
  if (MATRIX_BY_ROOT.has(root)) return;
  DYNAMIC_BITMASK_OVERRIDES.set(root, {
    root,
    formBitmask: formBitmask & 0x3ff,
    domainTags,
    notes: notes ?? 'Imported via bulk root pack',
  });
}

export function clearDynamicRootBitmasks(): void {
  DYNAMIC_BITMASK_OVERRIDES.clear();
}

export function getRootMatrixEntry(root: string): RootMatrixEntry {
  const found = MATRIX_BY_ROOT.get(root) ?? DYNAMIC_BITMASK_OVERRIDES.get(root);
  if (found) return found;
  return {
    root,
    formBitmask: DEFAULT_DYNAMIC_BITMASK,
    domainTags: ['dynamic_corpus'],
    notes: 'Default dynamic root bitmask (I, II, IV, VIII, X)',
  };
}

export function getRootBitmask(root: string, explicitBitmask?: number): number {
  const staticEntry = MATRIX_BY_ROOT.get(root);
  if (staticEntry) return staticEntry.formBitmask;
  if (typeof explicitBitmask === 'number') return explicitBitmask & 0x3ff;
  const dyn = DYNAMIC_BITMASK_OVERRIDES.get(root);
  if (dyn) return dyn.formBitmask;
  return DEFAULT_DYNAMIC_BITMASK;
}

export function isFormAllowedForRoot(root: string, form: VerbFormId): boolean {
  const e = getRootMatrixEntry(root);
  return (e.formBitmask & FORM_BIT[form]) !== 0;
}

export function getAllowedFormsForRoot(root: string): VerbFormId[] {
  return decodeFormsBitmask(getRootMatrixEntry(root).formBitmask);
}

export function getBlockedFormsForRoot(root: string): VerbFormId[] {
  const mask = getRootMatrixEntry(root).formBitmask;
  return ALL_VERB_FORMS.filter((f) => (mask & FORM_BIT[f]) === 0);
}
