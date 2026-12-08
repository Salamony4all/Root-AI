import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LEXICON,
  exportRootsPackJson,
  parseAndMergeRootsJson,
} from './lexicon';
import { peelCliticHypotheses } from './clitics';
import {
  applyPhonologicalRewrites,
  classifyRoot,
} from './phonology';
import {
  analyzeTokenMorphology,
  inflectNominalStem,
  synthesizeAllTenForms,
  synthesizeFormParadigm,
} from './morphology';
import { verifySentence } from './verifier';
import {
  runBatchCoverage,
  runGoldenRegressionSuite,
  SAMPLE_ARABIC_PASSAGES,
} from './coverageRunner';
import { runVerificationPipeline } from './proof';

test('Sprint 1: Deterministic Clitic Tokenizer peels proclitics (وَ/فَ, بِ/لِ/كَ, الـ, لِلـ) and enclitics without clipping roots', () => {
  const waKatabahu = peelCliticHypotheses('وَكَتَبَهُ');
  assert.ok(
    waKatabahu.some(
      (h) =>
        h.proclitics.some((p) => p.bare === 'و' && p.kind === 'CONJ') &&
        h.enclitic?.bare === 'ه' &&
        h.enclitic.person === 3 &&
        h.enclitic.gender === 'M' &&
        h.enclitic.roleOnVerb === 'OBJ'
    )
  );

  const biKitabihi = peelCliticHypotheses('بِكِتَابِهِ');
  assert.ok(
    biKitabihi.some(
      (h) =>
        h.proclitics.some((p) => p.bare === 'ب' && p.forcesGenitive) &&
        h.enclitic?.bare === 'ه' &&
        h.enclitic.roleOnNoun === 'GEN_POSS'
    )
  );

  const lilTalibi = peelCliticHypotheses('لِلطَّالِبِ');
  assert.ok(
    lilTalibi.some(
      (h) =>
        h.proclitics.some((p) => p.bare === 'ل' && p.kind === 'PREP') &&
        h.proclitics.some((p) => p.kind === 'DEF')
    )
  );

  // Root-initial و in وَصَلَ MUST keep unpeeled hypothesis intact!
  const wasala = peelCliticHypotheses('وَصَلَ');
  assert.ok(wasala.some((h) => h.proclitics.length === 0 && h.stem === 'وَصَلَ'));
});

test('Sprint 1: Forms I–X derivational templates and SG/DU/PL_M/PL_F inflection work algorithmically', () => {
  const all10 = synthesizeAllTenForms('ع-ل-م');
  assert.equal(all10.length, 10);
  assert.equal(all10.find((p) => p.form === 'II')?.pastActive.surface, 'عَلَّمَ');
  assert.equal(all10.find((p) => p.form === 'II')?.activeParticiple.surface, 'مُعَلِّم');
  assert.equal(all10.find((p) => p.form === 'V')?.pastActive.surface, 'تَعَلَّمَ');
  assert.equal(all10.find((p) => p.form === 'X')?.masdar.surface, 'اِسْتِعْلَام');

  const form8 = synthesizeFormParadigm('ج-ه-د', 'VIII')!;
  assert.equal(form8.pastActive.surface, 'اِجْتَهَدَ');
  assert.equal(form8.activeParticiple.surface, 'مُجْتَهِد');

  // Dual & Sound Plurals
  const dualNom = inflectNominalStem('طَالِب', { gender: 'M', number: 'DU', case: 'Nom', definite: true });
  const dualAcc = inflectNominalStem('طَالِب', { gender: 'M', number: 'DU', case: 'Acc', definite: true });
  const plMascNom = inflectNominalStem('مُجْتَهِد', { gender: 'M', number: 'PL', case: 'Nom', definite: true });
  const plFemGen = inflectNominalStem('طَالِب', { gender: 'F', number: 'PL', case: 'Gen', definite: false });

  assert.ok(dualNom.bare.endsWith('ان'));
  assert.ok(dualAcc.bare.endsWith('ين'));
  assert.ok(plMascNom.bare.endsWith('ون'));
  assert.ok(plFemGen.bare.endsWith('ات'));

  // Reverse analysis of dual & plural forms
  const analyzedDual = analyzeTokenMorphology('الطَّالِبَانِ', DEFAULT_LEXICON);
  assert.ok(analyzedDual.some((a) => a.root === 'ط-ل-ب' && a.number === 'DU' && a.case === 'Nom'));

  const analyzedFemPl = analyzeTokenMorphology('الطَّالِبَاتُ', DEFAULT_LEXICON);
  assert.ok(analyzedFemPl.some((a) => a.root === 'ط-ل-ب' && a.number === 'PL' && a.gender === 'F' && a.case === 'Nom'));
});

test('Sprint 2: Phonology Rewrite Engine derives hollow, defective, assimilated, and doubled forms with traces', () => {
  assert.equal(classifyRoot(['ق', 'و', 'ل']), 'hollow');
  assert.equal(classifyRoot(['د', 'ع', 'و']), 'defective');
  assert.equal(classifyRoot(['و', 'ص', 'ل']), 'assimilated');
  assert.equal(classifyRoot(['م', 'د', 'د']), 'doubled');

  // Hollow: ق-و-ل -> قَالَ, ب-ي-ع -> بَاعَ, ك-و-ن -> كَانَ
  const qala = synthesizeFormParadigm('ق-و-ل', 'I')!;
  assert.equal(qala.pastActive.surface, 'قَالَ');
  assert.equal(qala.presentActive.surface, 'يَقُولُ');
  assert.equal(qala.activeParticiple.surface, 'قَائِل');
  assert.ok(qala.pastActive.rulesApplied.some((r) => r.ruleId === 'ILAL_HOLLOW_PAST_ALIF'));

  const baa = synthesizeFormParadigm('ب-ي-ع', 'I')!;
  assert.equal(baa.pastActive.surface, 'بَاعَ');
  assert.equal(baa.presentActive.surface, 'يَبِيعُ');

  const kana = synthesizeFormParadigm('ك-و-ن', 'I')!;
  assert.equal(kana.pastActive.surface, 'كَانَ');

  // Defective: د-ع-و -> دَعَا, ر-م-ي -> رَمَى
  const daaa = synthesizeFormParadigm('د-ع-و', 'I')!;
  assert.equal(daaa.pastActive.surface, 'دَعَا');
  assert.equal(daaa.presentActive.surface, 'يَدْعُو');
  assert.ok(daaa.pastActive.rulesApplied.some((r) => r.ruleId === 'ILAL_DEFECTIVE_PAST_FINAL'));

  const rama = synthesizeFormParadigm('ر-م-ي', 'I')!;
  assert.equal(rama.pastActive.surface, 'رَمَى');
  assert.equal(rama.presentActive.surface, 'يَرْمِي');

  // Assimilated: و-ص-ل -> يَصِلُ
  const yasilu = synthesizeFormParadigm('و-ص-ل', 'I')!;
  assert.equal(yasilu.presentActive.surface, 'يَصِلُ');
  assert.ok(yasilu.presentActive.rulesApplied.some((r) => r.ruleId === 'ILAL_ASSIMILATED_WAW_DROP'));

  // Doubled: م-د-د -> مَدَّ, ع-د-د -> عَدَّ
  const madda = synthesizeFormParadigm('م-د-د', 'I')!;
  assert.equal(madda.pastActive.surface, 'مَدَّ');
  assert.equal(madda.presentActive.surface, 'يَمُدُّ');
  assert.ok(madda.pastActive.rulesApplied.some((r) => r.ruleId === 'IDGHAM_DOUBLED_PAST'));

  const adda = applyPhonologicalRewrites('عَدَدَ', ['ع', 'د', 'د'], {
    form: 'I',
    slot: 'past_active_3ms',
  });
  assert.equal(adda.surface, 'عَدَّ');
});

test('Sprint 3: Recursive Phrase Grammar enforces Iḍāfah, 4-way Naʿt, and Kāna/Inna case-flipping guards', async () => {
  // Iḍāfah: valid vs invalid (الـ on head)
  const idafahValid = verifySentence('كِتَابُ الطَّالِبِ جَدِيدٌ', DEFAULT_LEXICON);
  assert.equal(idafahValid.status, 'VERIFIED');
  assert.equal(idafahValid.phraseTree?.children?.[0]?.kind, 'NP_IDAFAH');
  assert.equal(idafahValid.phraseTree?.children?.[0]?.definite, true);

  const idafahInvalid = verifySentence('الْكِتَابُ الطَّالِبِ', DEFAULT_LEXICON);
  assert.equal(idafahInvalid.status, 'HALT');

  // 4-way Adjective vs Predicate disambiguation
  const natPhrase = verifySentence('الطَّالِبُ الْمُجْتَهِدُ', DEFAULT_LEXICON);
  assert.equal(natPhrase.status, 'VERIFIED');
  assert.equal(natPhrase.winner?.order, 'PHRASE_NAT');

  const predClause = verifySentence('الطَّالِبُ مُجْتَهِدٌ', DEFAULT_LEXICON);
  assert.equal(predClause.status, 'VERIFIED');
  assert.equal(predClause.winner?.order, 'NOMINAL_IS_A');

  const natBadGender = verifySentence('الطَّالِبُ الْمُجْتَهِدَةُ', DEFAULT_LEXICON);
  assert.equal(natBadGender.status, 'HALT');

  // Kāna (Nom subj + Acc pred) vs Inna (Acc subj + Nom pred)
  const kanaValid = await runVerificationPipeline('كَانَ الطَّالِبُ مُجْتَهِدًا', DEFAULT_LEXICON);
  assert.equal(kanaValid.verification.status, 'VERIFIED');
  assert.equal(kanaValid.verification.winner?.order, 'KANA');
  assert.ok(kanaValid.certificate?.sha256.length === 64);

  const kanaBad = verifySentence('كَانَ الطَّالِبُ مُجْتَهِدٌ', DEFAULT_LEXICON);
  assert.equal(kanaBad.status, 'HALT');

  const innaValid = await runVerificationPipeline('إِنَّ الطَّالِبَ مُجْتَهِدٌ', DEFAULT_LEXICON);
  assert.equal(innaValid.verification.status, 'VERIFIED');
  assert.equal(innaValid.verification.winner?.order, 'INNA');
  assert.ok(innaValid.certificate?.sha256.length === 64);

  const innaBad = verifySentence('إِنَّ الطَّالِبُ مُجْتَهِدٌ', DEFAULT_LEXICON);
  assert.equal(innaBad.status, 'HALT');
});

test('Sprint 4: Expanded 60+ root lexicon, JSON Bulk Import/Export, Batch Coverage Runner & 26 Golden Tests', async () => {
  assert.ok(DEFAULT_LEXICON.roots.length >= 60, `Expected >=60 roots, got ${DEFAULT_LEXICON.roots.length}`);

  // Bulk export & merge new custom root
  const exported = exportRootsPackJson(DEFAULT_LEXICON);
  assert.ok(exported.includes('ق-و-ل'));
  const merged = parseAndMergeRootsJson(
    JSON.stringify([{ root: 'ص-ب-ر', core_meaning: 'patience' }]),
    DEFAULT_LEXICON
  );
  assert.equal(merged.valid, true);
  assert.equal(merged.addedCount, 1);
  assert.equal(merged.corpus?.roots.length, DEFAULT_LEXICON.roots.length + 1);

  // Batch Coverage Runner on 12-sentence Classical Showcase -> 100% coverage!
  const showcaseReport = await runBatchCoverage(SAMPLE_ARABIC_PASSAGES[0].text, DEFAULT_LEXICON);
  assert.equal(showcaseReport.totalSentences, 12);
  assert.equal(showcaseReport.coveragePct, 100);
  assert.equal(showcaseReport.reportSha256.length, 64);

  // Batch Coverage Runner on Diagnostic Mixed passage categorizes OOV and Agreement HALTs
  const mixedReport = await runBatchCoverage(SAMPLE_ARABIC_PASSAGES[2].text, DEFAULT_LEXICON);
  assert.ok(mixedReport.haltedCount >= 4);
  const unknownRoots = mixedReport.bottlenecks.find((b) => b.category === 'UNKNOWN_ROOT')!;
  const agreementHalts = mixedReport.bottlenecks.find((b) => b.category === 'AGREEMENT_CASE_HALT')!;
  assert.ok(unknownRoots.count >= 1);
  assert.ok(agreementHalts.count >= 3);

  // All 26 Golden Regression Tests pass with deterministic SHA-256 seal!
  const golden1 = await runGoldenRegressionSuite(DEFAULT_LEXICON);
  const golden2 = await runGoldenRegressionSuite(DEFAULT_LEXICON);
  assert.equal(golden1.total, 26);
  assert.equal(golden1.passed, 26, `Failed golden tests: ${golden1.results.filter((r) => !r.passed).map((r) => `${r.testCase.id}:${r.diagnostics}`).join(' | ')}`);
  assert.equal(golden1.allPassed, true);
  assert.equal(golden1.suiteSha256, golden2.suiteSha256);
});
