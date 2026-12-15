import { IRAttrFactNode, IRFactNode, IRRuleNode } from './canonicalIR';

/**
 * ============================================================================
 * OPT-IN VERIFIABLE DOMAIN AXIOM PACKS
 * ============================================================================
 *
 * Non-negotiable Soundness Principle:
 *   These packs are NEVER loaded silently into the base `'general'` engine.
 *   In base mode, ungrounded queries (such as "Why does ice float on water?")
 *   MUST HALT with `HALT(UNGROUNDED_PREDICATE)`.
 *
 *   When a user explicitly activates a verifiable axiom pack (via
 *   `createMizanEngineState(['general', 'physics'])` or `/pack enable physics`),
 *   these exact, auditable logical axioms and physical constants enter the
 *   unified IR store, unlocking proof-certified deductions across both English
 *   and Arabic via E-Graph congruence closure and `s(CASP)` defeasible logic.
 */

export type AxiomPackId = 'physics' | 'biology';

export interface VerifiableAxiomPack {
  readonly id: AxiomPackId;
  readonly name: string;
  readonly arabicName: string;
  readonly description: string;
  readonly facts: readonly IRFactNode[];
  readonly attrFacts: readonly IRAttrFactNode[];
  readonly rules: readonly IRRuleNode[];
}

export const PHYSICS_HYDROSTATICS_AXIOM_PACK: VerifiableAxiomPack = {
  id: 'physics',
  name: 'Physics & Hydrostatics',
  arabicName: 'الْفِيزْيَاءُ وَتَوَازُنُ السَّوَائِلِ',
  description:
    'Archimedes buoyancy & density-comparison laws with verified physical constants for water, ice, wood, oil, iron, and mercury.',
  facts: [
    {
      kind: 'FACT',
      id: 'PHY-F1',
      atoms: [
        {
          kind: 'IS_A',
          subject: { kind: 'CONST', key: 'water', display: 'water' },
          typeKey: 'liquid',
          typeDisplay: 'liquid',
          polarity: 'POSITIVE',
        },
      ],
      provenance: 'axiom_pack:physics',
      rawText: 'Water is a liquid.',
      language: 'en',
      anaphora: [],
    },
    {
      kind: 'FACT',
      id: 'PHY-F2',
      atoms: [
        {
          kind: 'IS_A',
          subject: { kind: 'CONST', key: 'mercury', display: 'mercury' },
          typeKey: 'liquid',
          typeDisplay: 'liquid',
          polarity: 'POSITIVE',
        },
      ],
      provenance: 'axiom_pack:physics',
      rawText: 'Mercury is a liquid.',
      language: 'en',
      anaphora: [],
    },
  ],
  attrFacts: [
    {
      kind: 'ATTR_FACT',
      id: 'PHY-A1',
      entity: { kind: 'CONST', key: 'ice', display: 'ice' },
      attr: 'density',
      value: 0.917,
      unit: 'g/cm³',
      rawText: 'density(ice) = 0.917 g/cm³',
      language: 'en',
    },
    {
      kind: 'ATTR_FACT',
      id: 'PHY-A2',
      entity: { kind: 'CONST', key: 'water', display: 'water' },
      attr: 'density',
      value: 1.0,
      unit: 'g/cm³',
      rawText: 'density(water) = 1.000 g/cm³',
      language: 'en',
    },
    {
      kind: 'ATTR_FACT',
      id: 'PHY-A3',
      entity: { kind: 'CONST', key: 'wood', display: 'wood' },
      attr: 'density',
      value: 0.65,
      unit: 'g/cm³',
      rawText: 'density(wood) = 0.65 g/cm³',
      language: 'en',
    },
    {
      kind: 'ATTR_FACT',
      id: 'PHY-A4',
      entity: { kind: 'CONST', key: 'oil', display: 'oil' },
      attr: 'density',
      value: 0.88,
      unit: 'g/cm³',
      rawText: 'density(oil) = 0.88 g/cm³',
      language: 'en',
    },
    {
      kind: 'ATTR_FACT',
      id: 'PHY-A5',
      entity: { kind: 'CONST', key: 'iron', display: 'iron' },
      attr: 'density',
      value: 7.874,
      unit: 'g/cm³',
      rawText: 'density(iron) = 7.874 g/cm³',
      language: 'en',
    },
    {
      kind: 'ATTR_FACT',
      id: 'PHY-A6',
      entity: { kind: 'CONST', key: 'mercury', display: 'mercury' },
      attr: 'density',
      value: 13.534,
      unit: 'g/cm³',
      rawText: 'density(mercury) = 13.534 g/cm³',
      language: 'en',
    },
  ],
  rules: [
    {
      kind: 'RULE',
      id: 'PHY-R1-ARCHIMEDES-FLOAT',
      modality: 'STRICT',
      forallVars: ['x', 'y'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'y' },
          typeKey: 'liquid',
          typeDisplay: 'liquid',
          polarity: 'POSITIVE',
        },
      ],
      attrConstraints: [
        {
          attr: 'density',
          op: 'lt',
          lhs: { kind: 'VAR', name: 'x' },
          rhs: { kind: 'VAR', name: 'y' },
        },
      ],
      conclusion: {
        kind: 'PRED',
        predKey: 'float',
        predDisplay: 'float',
        args: [
          { kind: 'VAR', name: 'x' },
          { kind: 'VAR', name: 'y' },
        ],
        polarity: 'POSITIVE',
        arabicRoot: 'ط-ف-و',
        grounded: true,
      },
      rawText: 'Archimedes Principle: ∀x,y (liquid(y) ∧ density(x) < density(y) ⇒ float(x, y))',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'PHY-R2-ARCHIMEDES-SINK',
      modality: 'EXCEPTION',
      forallVars: ['x', 'y'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'y' },
          typeKey: 'liquid',
          typeDisplay: 'liquid',
          polarity: 'POSITIVE',
        },
      ],
      attrConstraints: [
        {
          attr: 'density',
          op: 'gt',
          lhs: { kind: 'VAR', name: 'x' },
          rhs: { kind: 'VAR', name: 'y' },
        },
      ],
      conclusion: {
        kind: 'PRED',
        predKey: 'float',
        predDisplay: 'float',
        args: [
          { kind: 'VAR', name: 'x' },
          { kind: 'VAR', name: 'y' },
        ],
        polarity: 'NEGATIVE',
        arabicRoot: 'ط-ف-و',
        grounded: true,
      },
      rawText: 'Archimedes Sink Law: ∀x,y (liquid(y) ∧ density(x) > density(y) ⇒ ¬float(x, y))',
      language: 'en',
    },
  ],
};

export const BIOLOGY_DEFEASIBLE_AXIOM_PACK: VerifiableAxiomPack = {
  id: 'biology',
  name: 'Biology & Defeasible Taxonomy',
  arabicName: 'عِلْمُ الْأَحْيَاءِ وَالتَّصْنِيفُ الِاسْتِثْنَائِيُّ',
  description:
    'Defeasible biological taxonomy with s(CASP) defaults and exceptions (birds normally fly except penguins/ostriches; mammals normally live on land except whales).',
  facts: [],
  attrFacts: [],
  rules: [
    {
      kind: 'RULE',
      id: 'BIO-D1-BIRDS-FLY',
      modality: 'DEFEASIBLE',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'bird',
          typeDisplay: 'bird',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'PRED',
        predKey: 'fly',
        predDisplay: 'fly',
        args: [{ kind: 'VAR', name: 'x' }],
        polarity: 'POSITIVE',
        arabicRoot: 'ط-ي-ر',
        grounded: true,
      },
      rawText: 'Birds normally fly.',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'BIO-S1-PENGUIN-BIRD',
      modality: 'STRICT',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'penguin',
          typeDisplay: 'penguin',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'IS_A',
        subject: { kind: 'VAR', name: 'x' },
        typeKey: 'bird',
        typeDisplay: 'bird',
        polarity: 'POSITIVE',
      },
      rawText: 'Penguins are birds.',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'BIO-E1-PENGUIN-NO-FLY',
      modality: 'EXCEPTION',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'penguin',
          typeDisplay: 'penguin',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'PRED',
        predKey: 'fly',
        predDisplay: 'fly',
        args: [{ kind: 'VAR', name: 'x' }],
        polarity: 'NEGATIVE',
        arabicRoot: 'ط-ي-ر',
        grounded: true,
      },
      rawText: 'Penguins do not fly (exception to BIO-D1-BIRDS-FLY).',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'BIO-S2-OSTRICH-BIRD',
      modality: 'STRICT',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'ostrich',
          typeDisplay: 'ostrich',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'IS_A',
        subject: { kind: 'VAR', name: 'x' },
        typeKey: 'bird',
        typeDisplay: 'bird',
        polarity: 'POSITIVE',
      },
      rawText: 'Ostriches are birds.',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'BIO-E2-OSTRICH-NO-FLY',
      modality: 'EXCEPTION',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'ostrich',
          typeDisplay: 'ostrich',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'PRED',
        predKey: 'fly',
        predDisplay: 'fly',
        args: [{ kind: 'VAR', name: 'x' }],
        polarity: 'NEGATIVE',
        arabicRoot: 'ط-ي-ر',
        grounded: true,
      },
      rawText: 'Ostriches do not fly (exception to BIO-D1-BIRDS-FLY).',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'BIO-D2-MAMMALS-LAND',
      modality: 'DEFEASIBLE',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'mammal',
          typeDisplay: 'mammal',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'PRED',
        predKey: 'live',
        predDisplay: 'live',
        args: [
          { kind: 'VAR', name: 'x' },
          { kind: 'CONST', key: 'land', display: 'land' },
        ],
        polarity: 'POSITIVE',
        arabicRoot: 'ع-ي-ش',
        grounded: true,
      },
      rawText: 'Mammals normally live on land.',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'BIO-S3-WHALE-MAMMAL',
      modality: 'STRICT',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'whale',
          typeDisplay: 'whale',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'IS_A',
        subject: { kind: 'VAR', name: 'x' },
        typeKey: 'mammal',
        typeDisplay: 'mammal',
        polarity: 'POSITIVE',
      },
      rawText: 'Whales are mammals.',
      language: 'en',
    },
    {
      kind: 'RULE',
      id: 'BIO-E3-WHALE-NO-LAND',
      modality: 'EXCEPTION',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'whale',
          typeDisplay: 'whale',
          polarity: 'POSITIVE',
        },
      ],
      conclusion: {
        kind: 'PRED',
        predKey: 'live',
        predDisplay: 'live',
        args: [
          { kind: 'VAR', name: 'x' },
          { kind: 'CONST', key: 'land', display: 'land' },
        ],
        polarity: 'NEGATIVE',
        arabicRoot: 'ع-ي-ش',
        grounded: true,
      },
      rawText: 'Whales do not live on land (exception to BIO-D2-MAMMALS-LAND).',
      language: 'en',
    },
  ],
};

export const VERIFIABLE_AXIOM_PACKS: Record<AxiomPackId, VerifiableAxiomPack> = {
  physics: PHYSICS_HYDROSTATICS_AXIOM_PACK,
  biology: BIOLOGY_DEFEASIBLE_AXIOM_PACK,
};

export function getVerifiableAxiomPack(id: string): VerifiableAxiomPack | null {
  const key = id.trim().toLowerCase();
  if (key === 'physics' || key === 'hydrostatics') return PHYSICS_HYDROSTATICS_AXIOM_PACK;
  if (key === 'biology' || key === 'taxonomy') return BIOLOGY_DEFEASIBLE_AXIOM_PACK;
  return null;
}
