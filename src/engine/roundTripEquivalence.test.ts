import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareMeaning,
  extractSemanticSignature,
  parseCompareMeaningRequest,
  rewriteWithProof,
} from './roundTripEquivalence';

// Authored smoke tests (labelled smoke, NOT blind/sealed validation).
test('smoke: dropped negation + modality weakening are pinpointed, never equivalent', () => {
  const r = compareMeaning(
    'All employees must not share personal data.',
    'All employees must share personal data.',
  );
  assert.equal(r.equivalent, false);
  assert.ok(r.diffs.some((d) => d.kind === 'dropped_negation'));
  assert.ok(r.diffs.some((d) => d.kind === 'modality_drift'));
  assert.equal(r.verified, false);
  const weak = compareMeaning('All employees must share data.', 'Some employees may share data.');
  assert.ok(weak.diffs.some((d) => d.kind === 'quantifier_drift'));
  assert.ok(weak.diffs.some((d) => d.kind === 'modality_drift'));
});

test('smoke: unit-equivalent paraphrase diff 0; numeric drift exact', () => {
  assert.equal(compareMeaning('The tunnel length is 1.5 km.', 'The tunnel length is 1500 m.').equivalent, true);
  const drift = compareMeaning('The tunnel length is 1500 m.', 'The tunnel length is 1600 m.');
  assert.equal(drift.equivalent, false);
  assert.ok(drift.diffs.some((d) => d.kind === 'numeric_or_unit_drift'));
});

test('smoke: role swap, missing and invented clauses', () => {
  const swap = compareMeaning('The student wrote the lesson.', 'The lesson wrote the student.');
  assert.ok(swap.diffs.some((d) => d.kind === 'role_swap'));
  const missing = compareMeaning(
    'Employees must protect data. Managers must approve access.',
    'Employees must protect data.',
  );
  assert.ok(missing.diffs.some((d) => d.kind === 'missing_clause'));
  const invented = compareMeaning(
    'Employees must protect data.',
    'Employees must protect data. Employees must delete data.',
  );
  assert.ok(invented.diffs.some((d) => d.kind === 'invented_clause'));
});

test('smoke: register shift and bilingual equivalence; Arabic modality drift', () => {
  assert.equal(compareMeaning('Heat causes expansion.', 'Indeed, heat causes expansion.').equivalent, true);
  assert.equal(compareMeaning('Heat causes expansion.', 'Expansion is brought about by heat.').equivalent, true);
  assert.equal(compareMeaning('الطالب كتب الدرس.', 'The student wrote the lesson.').equivalent, true);
  const ar = compareMeaning('يجب على الموظفين حماية البيانات.', 'يجوز للموظفين حماية البيانات.');
  assert.equal(ar.equivalent, false);
  assert.ok(ar.diffs.some((d) => d.kind === 'modality_drift'));
  assert.ok(ar.summaryAr.length > 0);
});

test('smoke: signature carries root/wazn/quantifier/modality/numeric/temporal', () => {
  const sig = extractSemanticSignature('All employees must not share personal data within 30 days.');
  const f = sig.frames[0];
  assert.equal(f.quantifier, 'all');
  assert.equal(f.modality, 'must_not');
  assert.equal(f.polarity, 'NEGATIVE');
  assert.equal(f.numeric[0]?.value, '2592000');
  assert.ok(f.temporal.includes('deadline'));
  assert.equal(sig.verified, false);
});

test('smoke: rewriteWithProof checks all 5 registers, parseCompareMeaningRequest', () => {
  const proof = rewriteWithProof('heat causes expansion; ice is less dense than water');
  assert.equal(proof.registers.length, 5);
  assert.ok(proof.registers.every((r) => r.diffsEn.length === 0));
  assert.equal(proof.verified, false);
  assert.deepEqual(
    parseCompareMeaningRequest('Compare meaning: Heat causes expansion. || Expansion is brought about by heat.'),
    { source: 'Heat causes expansion.', target: 'Expansion is brought about by heat.' },
  );
  assert.ok(parseCompareMeaningRequest('قارن المعنى: الحرارة تسبب التمدد || التمدد يسبب الطفو'));
  assert.equal(parseCompareMeaningRequest('Heat causes expansion.'), null);
});

// Spent external sealed-trap regression (curriculum, NOT fresh sealed
// evidence): direction/bound operators, No-noun prohibition, Arabic
// proclitic quantifier/modality, clean summaryAr, Balagha rewrite.
test('spent-trap regression: temporal/numeric direction flips classified, unit equivalence preserved', () => {
  const t = compareMeaning('The vendor must ship before 2027-06-01.', 'The vendor must ship after 2027-06-01.');
  assert.equal(t.equivalent, false);
  assert.ok(t.diffs.some((d) => d.kind === 'temporal_drift'));
  assert.ok(!t.diffs.some((d) => d.kind === 'role_swap'));
  const n = compareMeaning('Each crate must weigh at most 50 kg.', 'Each crate must weigh at least 50 kg.');
  assert.ok(n.diffs.some((d) => d.kind === 'numeric_or_unit_drift'));
  assert.ok(!n.diffs.some((d) => d.kind === 'role_swap'));
  const c = compareMeaning(
    'All carriers must insure cargo up to 2 km from port. No carrier may subcontract storage.',
    'Some carriers should insure cargo up to 2000 m from port. Carriers may subcontract storage.',
  );
  assert.ok(c.diffs.some((d) => d.kind === 'quantifier_drift'));
  assert.ok(c.diffs.some((d) => d.kind === 'modality_drift'));
  assert.ok(c.diffs.some((d) => d.kind === 'dropped_negation'));
  assert.ok(!c.diffs.some((d) => d.kind === 'numeric_or_unit_drift'));
  assert.ok(!c.diffs.some((d) => d.kind === 'role_swap'));
});

test('spent-trap regression: passive preservation, role swap, Arabic policy drift, clean summaryAr', () => {
  assert.equal(compareMeaning('The inspector must seal the vault.', 'The vault must be sealed by the inspector.').equivalent, true);
  const swap = compareMeaning('The inspector must seal the vault.', 'The vault must seal the inspector.');
  assert.ok(swap.diffs.some((d) => d.kind === 'role_swap'));
  const ar = compareMeaning(
    'يجب على جميع المهندسين فحص الجسر كل عام. ويحظر على أي مقاول تعديل المخطط.',
    'يجوز لبعض المهندسين فحص الجسر كل عام. ويجوز للمقاول تعديل المخطط.',
  );
  assert.equal(ar.equivalent, false);
  assert.ok(ar.diffs.some((d) => d.kind === 'quantifier_drift'));
  assert.ok(ar.diffs.filter((d) => d.kind === 'modality_drift').length >= 2);
  assert.ok(ar.diffs.some((d) => d.kind === 'dropped_negation'));
  assert.ok(!ar.summaryAr.includes('(?:'));
  assert.ok(ar.summaryAr.includes('أنت المُتحقِّق'));
});

test('spent-trap regression: rewriteWithProof Balagha registers round-trip; dropped agent pinpointed', async () => {
  const { composeFluentTextFromRoot } = await import('./algebraicTextGenerator');
  const proof = rewriteWithProof(composeFluentTextFromRoot('ع-ل-م'));
  assert.equal(proof.equivalent, true);
  assert.equal(proof.semanticDiff, 0);
  assert.ok(!proof.summaryAr.includes('(?:'));
  const chain = rewriteWithProof('Sunlight causes evaporation; evaporation causes clouds; clouds cause rain');
  // All 5 registers round-trip clean: the generated Arabic
  // participial surface (evaporation مُسَبَّبٌ) drops the named
  // agent, but the agent link is recoverable from the bundle clause
  // structure that generated the register, so the proof binds it
  // there — and only there (arbitrary-text trap below).
  assert.equal(chain.semanticDiff, 0);
  assert.ok(chain.registers.every((r) => r.semanticDiff === 0));
  // Arbitrary text gets no provenance binding: a dropped named
  // agent in compareMeaning still pinpoints, never equivalent.
  const trap = compareMeaning('Sunlight causes evaporation.', 'evaporation مُسَبَّبٌ.');
  assert.equal(trap.equivalent, false);
  assert.ok(trap.diffs.some((d) => d.kind === 'role_swap'));
  const trapAr = compareMeaning('Sunlight causes evaporation.', 'التبخر مسبب.');
  assert.equal(trapAr.equivalent, false);
  assert.ok(trapAr.diffs.length > 0);
});

// External blind-benchmark regression (curriculum, NOT fresh sealed
// evidence): unit-aware temporal extraction + lexicon-free unseen
// triliteral root linking.
test('regression: 4-digit quantity is never a year; within+distance is not a deadline', () => {
  const pipe = compareMeaning('The pipe is within 2 km of port.', 'The pipe is within 2000 m of port.');
  assert.equal(pipe.equivalent, true);
  assert.equal(pipe.semanticDiff, 0);
  assert.deepEqual(pipe.source.frames[0].temporal, []);
  assert.deepEqual(pipe.target.frames[0].temporal, []);
  for (const text of ['The load is 2000 kg.', 'The tank holds 1950 L.', 'Revenue in 2025 SAR rose.']) {
    assert.ok(!extractSemanticSignature(text).frames[0].temporal.some((t) => t.startsWith('year:')), text);
  }
  // Genuine years and duration deadlines still anchor.
  assert.ok(extractSemanticSignature('It happened in 2020.').frames[0].temporal.includes('year:2020'));
  assert.ok(extractSemanticSignature('Ship within 5 days.').frames[0].temporal.includes('deadline'));
  assert.ok(extractSemanticSignature('يجب التسليم خلال ٥ أيام.').frames[0].temporal.includes('deadline'));
  assert.ok(!extractSemanticSignature('يجب التسليم خلال ٢٠٠٠ متر.').frames[0].temporal.includes('deadline'));
  const flip = compareMeaning('It happened before 2020.', 'It happened after 2020.');
  assert.ok(flip.diffs.some((d) => d.kind === 'temporal_drift'));
});

test('regression: unseen triliteral roots round-trip diff 0 with no dictionary entry', async () => {
  const { composeFluentTextFromRoot } = await import('./algebraicTextGenerator');
  // Sound (incl. prefix-like first radical), hollow, doubled,
  // final-weak, and initial-weak unseen roots: structural
  // enact [C1-C2-C3] surface links EN <-> AR by root algebra alone.
  for (const root of ['ز-خ-ر', 'ت-د-ص', 'ن-د-ر', 'م-ه-خ', 'ه-و-ث', 'ذ-ع-ع', 'ض-ظ-ي', 'و-ج-ب']) {
    const proof = rewriteWithProof(composeFluentTextFromRoot(root));
    assert.equal(proof.semanticDiff, 0, root);
    assert.equal(proof.equivalent, true, root);
    assert.equal(proof.verified, false);
  }
  // A different structural root tag is real drift, never equivalent.
  const drift = compareMeaning(
    'The enacter enacted [ز-خ-ر] the enacted [ز-خ-ر] work.',
    'The enacter enacted [ش-م-خ] the enacted [ش-م-خ] work.',
  );
  assert.equal(drift.equivalent, false);
  assert.ok(drift.diffs.some((d) => d.kind === 'predicate_drift'));
});

// Participial voice by wazn+vocalization (authored smoke): active
// فاعل/مُفعِل subject=agent, passive مفعول/مُفعَل subject=patient
// with بـ-agent explicit or implicit same-root agent flagged.
test('smoke: participial agent/patient roles by voice', () => {
  assert.equal(compareMeaning('Sunlight causes evaporation.', 'sunlight مُسَبِّبٌ evaporation.').equivalent, true);
  assert.equal(compareMeaning('The student wrote the lesson.', 'الدرس مكتوب بالطالب.').equivalent, true);
  assert.equal(compareMeaning('The student wrote the lesson.', 'الطالب كاتب الدرس.').equivalent, true);
  const implicit = extractSemanticSignature('evaporation مُسَبَّبٌ.').frames[0];
  assert.equal(implicit.agentImplicit, true);
  assert.equal(implicit.patient, 'evaporation');
  // Root-derived implicit agent matches its own root's enacter;
  // a different named agent is drift (trap above), never filled.
  const sig = extractSemanticSignature('الْمَوْفِيٌُّ مَوْفِيٌ.');
  assert.equal(sig.frames[0].root, 'و-ف-ي');
});

// Weak/hamzated tail (authored smoke over systematic classes;
// full sampled counts in the work report): lafif mafruq/maqrun,
// hamza+weak in every position pair, triple combos round-trip
// diff 0 by ilal/ibdal/hamza algebra, no lexicon entries.
test('smoke: lafif and hamza-weak roots round-trip diff 0', async () => {
  const { composeFluentTextFromRoot } = await import('./algebraicTextGenerator');
  for (const root of [
    'و-ف-ي', 'ي-س-ر', // lafif mafruq
    'م-و-ي', 'ط-ي-و', 'م-و-و', 'م-ي-ي', // lafif maqrun
    'أ-و-ب', 'إ-و-ب', 'ء-ي-ب', // hamza1 + weak2
    'إ-ل-ي', 'أ-س-ي', // hamza1 + weak3
    'و-أ-د', 'ي-ئ-س', // weak1 + hamza2
    'و-ط-أ', 'ي-ق-ء', // weak1 + hamza3
    'ب-أ-و', 'ر-أ-ي', // hamza2 + weak3 (incl. hamza-elided يُري)
    'م-و-ء', 'ب-ي-أ', // weak2 + hamza3
    'و-أ-و', 'أ-ي-ي', 'و-ي-ء', // triple weak/hamza
    'و-ع-ي', 'ض-و-أ', // English -ness/-ate lemma tail
  ]) {
    const proof = rewriteWithProof(composeFluentTextFromRoot(root));
    assert.equal(proof.semanticDiff, 0, root);
    assert.equal(proof.verified, false);
  }
});

// Fronting/taqdim in clauseParser (authored smoke): roles by case,
// preposition, voice and agreement, not token position. Lives here
// because clauseParser has no single existing test file.
test('smoke: clauseParser fronting roles (PP, passive, OVS, agreement)', async () => {
  const { parseDocumentClaims } = await import('./clauseParser');
  const atoms = (s: string) => parseDocumentClaims(s, 'smoke');
  const has = (s: string, pred: string, args: string[]) =>
    atoms(s).some((a) => a.predicate === pred && JSON.stringify(a.args) === JSON.stringify(args) && a.verified === false);
  // PP-fronted adjunct, VSO and SVO remainders; no في glue atom.
  assert.ok(has('في المدينة تسبب الرياح القوية ارتفاع الأمواج.', 'تسبب', ['الرياح_القوية', 'ارتفاع_الأمواج']));
  assert.ok(has('في المدينة الرياح القوية تسبب ارتفاع الأمواج.', 'تسبب', ['الرياح_القوية', 'ارتفاع_الأمواج']));
  assert.ok(!atoms('في المدينة تسبب الرياح القوية ارتفاع الأمواج.').some((a) => a.predicate === 'في'));
  assert.ok(has('في المدرسة الطالب يقرأ الكتاب.', 'يقرأ', ['الطالب', 'الكتاب']));
  // Agent-fronted passive (voice by بواسطة) and PP-fronted passive.
  assert.ok(has('بواسطة الطالب كُتِب الدرس.', 'كتب', ['الطالب', 'الدرس']));
  assert.ok(has('في المدينة يُسبَّب ارتفاع الأمواج بواسطة الرياح القوية.', 'يسبب', ['الرياح_القوية', 'ارتفاع_الأمواج']));
  // Causal-fronted بسبب governs the resultant cause slot.
  assert.ok(has('بسبب الرياح القوية ترتفع الأمواج في المدينة.', 'ترتفع', ['الأمواج', 'الرياح_القوية']));
  // Object fronting with resumptive enclitic (+ PP adjunct inside).
  assert.ok(has('الدرس كتبه الطالب.', 'كتب', ['الطالب', 'الدرس']));
  assert.ok(has('ارتفاع الأمواج في المدينة تسببه الرياح القوية.', 'تسبب', ['الرياح_القوية', 'ارتفاع_الأمواج']));
  // Case-marked OVS: accusative = object, nominative = subject.
  assert.ok(has('الدرسَ كتب الطالبُ.', 'كتب', ['الطالب', 'الدرس']));
  assert.ok(has('كتب الدرسَ الطالبُ.', 'كتب', ['الطالب', 'الدرس']));
  // Agreement OVS: masc verb cannot agree with fem first NP.
  assert.ok(has('كتب الرسالة الطالب.', 'كتب', ['الطالب', 'الرسالة']));
  assert.ok(has('الرسالة كتب الطالب.', 'كتب', ['الطالب', 'الرسالة']));
  // SVO past and verb + PP adjunct + subject + object.
  assert.ok(has('الطالب كتب الدرس في المدرسة.', 'كتب', ['الطالب', 'الدرس']));
  assert.ok(has('تسبب في المدينة الرياح القوية ارتفاع الأمواج.', 'تسبب', ['الرياح_القوية', 'ارتفاع_الأمواج']));
  // Ambiguous unvocalized order is not guessed into a swapped pair:
  // ضرب موسى عيسى tie mints no 2-arg role pair.
  assert.ok(!atoms('ضرب موسى عيسى.').some((a) => a.args.length === 2
    && a.args.includes('موسى') && a.args.includes('عيسى')));
});

test('regression (spent sealed audit): silent-e/irregular participles, hollow maful, lexical yalzam', () => {
  assert.equal(compareMeaning('The bridge becomes built', 'The bridge is built').equivalent, true);
  assert.equal(compareMeaning('The letter becomes read', 'The letter is read').equivalent, true);
  assert.equal(compareMeaning('The team arrived', 'The team arrive').equivalent, true);
  assert.equal(compareMeaning('The city seized the port', 'The port was seized by the city').equivalent, true);
  // Hollow مفعول مبيع + Form VII resultant منباع: no invented patient.
  const hollow = extractSemanticSignature('الْمَبِيعُ مُنْبَاعٌ').frames[0];
  assert.equal(hollow.relation, 'RESULTANT');
  assert.equal(hollow.patient, undefined);
  assert.equal(extractSemanticSignature('الكتاب مبيع').frames[0].root, 'ب-ي-ع');
  // Lexical يُلْزِمُ (Form IV, root ل-ز-م) is causative, not must-modal;
  // modal يلزم على stays obligation.
  const lex = extractSemanticSignature('المدير يُلْزِمُ الموظفين بالحضور').frames[0];
  assert.equal(lex.root, 'ل-ز-م');
  assert.equal(lex.modality, 'none');
  const modal = extractSemanticSignature('يلزم على الموظفين الحضور').frames[0];
  assert.equal(modal.modality, 'must');
  assert.equal(compareMeaning('المدير يُلْزِمُ الموظفين بالحضور', 'يجب على الموظفين الحضور').equivalent, false);
});
