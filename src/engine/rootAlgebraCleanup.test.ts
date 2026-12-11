import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decomposeArabicVerb } from './morphologicalAlgebra';
import {
  applySituationStatement,
  createEmptySituationState,
  querySituationState,
  resolveArabicVerbFrame,
} from './situationEngine';
import {
  getRootLexiconRegistryStats,
  lookupUnifiedEntriesByRoot,
  lookupUnifiedRootEntryByArabic,
  lookupUnifiedRootEntryByEnglish,
  registerRuntimeRootLexiconEntry,
} from './rootLexiconRegistry';

describe('Pure Arabic Root+Wazn Algebra & Unified Root-Indexed Lexicon Registry', () => {
  it('RA-01: decomposes Form VIII ن/س-initial verbs (انتقل, استلم) and 3-char ت-initial past (ترك) accurately', () => {
    const intaqal = decomposeArabicVerb('انتقل');
    assert.ok(intaqal);
    assert.equal(intaqal.root, 'ن-ق-ل');
    assert.equal(intaqal.form, 'VIII');

    const yantaqil = decomposeArabicVerb('ينتقل');
    assert.ok(yantaqil);
    assert.equal(yantaqil.root, 'ن-ق-ل');
    assert.equal(yantaqil.form, 'VIII');

    const istalam = decomposeArabicVerb('استلم');
    assert.ok(istalam);
    assert.equal(istalam.root, 'س-ل-م');
    assert.equal(istalam.form, 'VIII');

    const tarak = decomposeArabicVerb('ترك');
    assert.ok(tarak);
    assert.equal(tarak.root, 'ت-ر-ك');
    assert.equal(tarak.form, 'I');
  });

  it('RA-02: resolves unseen Arabic conjugations (dual, plural, 1st/2nd person, unhamzated Form IV) via pure root+wazn algebra', () => {
    // Unseen dual, masculine plural, imperfect plural, and 1st-person plural conjugations
    assert.equal(resolveArabicVerbFrame('دخلا'), 'motion_in');
    assert.equal(resolveArabicVerbFrame('دخلوا'), 'motion_in');
    assert.equal(resolveArabicVerbFrame('يدخلون'), 'motion_in');
    assert.equal(resolveArabicVerbFrame('دخلنا'), 'motion_in');
    assert.equal(resolveArabicVerbFrame('غادروا'), 'motion_out');
    assert.equal(resolveArabicVerbFrame('يغادرون'), 'motion_out');
    assert.equal(resolveArabicVerbFrame('انصرفوا'), 'motion_out');
    assert.equal(resolveArabicVerbFrame('انتقلوا'), 'motion_to');
    assert.equal(resolveArabicVerbFrame('فتحا'), 'open');
    assert.equal(resolveArabicVerbFrame('يفتحون'), 'open');
    assert.equal(resolveArabicVerbFrame('أغلقوا'), 'close');
    assert.equal(resolveArabicVerbFrame('اغلقوا'), 'close');
    assert.equal(resolveArabicVerbFrame('يغلقون'), 'close');
    assert.equal(resolveArabicVerbFrame('اشتروا'), 'acquire');
    assert.equal(resolveArabicVerbFrame('التقط'), 'acquire');
    assert.equal(resolveArabicVerbFrame('استلم'), 'acquire');
    assert.equal(resolveArabicVerbFrame('ترك'), 'put');
    assert.equal(resolveArabicVerbFrame('ظل'), 'stay');
    assert.equal(resolveArabicVerbFrame('بنت'), 'create');
    assert.equal(resolveArabicVerbFrame('راى'), 'perceive');
    assert.equal(resolveArabicVerbFrame('رات'), 'perceive');

    // Critical soundness guards: Form VII/V/X/II and definite nouns MUST NOT be hijacked
    assert.equal(resolveArabicVerbFrame('انفتح'), undefined);
    assert.equal(resolveArabicVerbFrame('انكسر'), undefined);
    assert.equal(resolveArabicVerbFrame('انغلق'), undefined);
    assert.equal(resolveArabicVerbFrame('استفتح'), undefined);
    assert.equal(resolveArabicVerbFrame('استعلم'), undefined);
    assert.equal(resolveArabicVerbFrame('تنظفت'), undefined);
    assert.equal(resolveArabicVerbFrame('علّم'), undefined);
    assert.equal(resolveArabicVerbFrame('الكتاب'), undefined);
    assert.equal(resolveArabicVerbFrame('الباب'), undefined);
  });

  it('RA-03: updates live situationEngine state through root+wazn algebra on Form VIII and Form IV events', async () => {
    let state = createEmptySituationState();

    const s1 = await applySituationStatement('انتقل علي إلى الغرفة', state);
    assert.ok(s1 && s1.status === 'VERIFIED');
    state = s1.nextState;

    const q1 = await querySituationState('أين علي؟', state);
    assert.ok(q1 && q1.status === 'PROVEN_VALUE');
    assert.match(q1.arabicAnswer, /الغرفة/);

    const s2 = await applySituationStatement('فتح علي الباب', state);
    assert.ok(s2 && s2.status === 'VERIFIED');
    state = s2.nextState;

    const s3 = await applySituationStatement('اغلق زيد الباب', state);
    assert.ok(s3 && s3.status === 'VERIFIED');
    state = s3.nextState;

    const q2 = await querySituationState('هل الباب مفتوح؟', state);
    assert.ok(q2 && q2.status === 'PROVEN_NO');
    assert.match(q2.arabicAnswer, /لا|مغلق/);
  });

  it('RA-04: consolidates UX Bridge, Dictionary, Web SOT, and runtime concepts into one root-indexed registry', () => {
    const stats = getRootLexiconRegistryStats();
    assert.ok(stats.totalEntries > 50, 'Unified registry must consolidate all base catalogs');
    assert.ok(stats.uniqueRoots > 30, 'Unified registry must index entries by authentic Arabic roots');

    // Morphologically synthesized (root, pattern) entry (`ط-ل-ب` + `فَاعِل` -> `طَالِب`)
    const studentByEn = lookupUnifiedRootEntryByEnglish('student');
    assert.ok(studentByEn, 'student must resolve from unified root registry');
    assert.equal(studentByEn.root, 'ط-ل-ب');
    assert.match(studentByEn.arabicDefinite, /الطالب|الطَّالِب/);

    // Root-indexed lookup finds all entries anchored in `ط-ل-ب` and `م-و-ه`
    assert.ok(lookupUnifiedEntriesByRoot('ط-ل-ب').length >= 1);
    assert.ok(lookupUnifiedEntriesByRoot('م-و-ه').length >= 1);

    // Geographic entities previously duplicated across UX Bridge & Web SOT resolve cleanly from the single registry
    const cairo = lookupUnifiedRootEntryByEnglish('Cairo');
    assert.ok(cairo, 'Cairo must resolve cleanly from rootLexiconRegistry');
    assert.match(cairo.arabicDefinite, /القاهرة|قاهرة/);

    // Runtime dynamic growth immediately registers by root, Arabic stem, and English alias
    registerRuntimeRootLexiconEntry({
      arabicSurface: 'بَلُّور',
      englishCanonical: 'crystal',
      root: 'ب-ل-ر',
    });
    const crystalByEn = lookupUnifiedRootEntryByEnglish('crystal');
    assert.ok(crystalByEn);
    assert.equal(crystalByEn.root, 'ب-ل-ر');
    const crystalByAr = lookupUnifiedRootEntryByArabic('البلور');
    assert.ok(crystalByAr);
    assert.equal(crystalByAr.englishCanonical, 'crystal');
    assert.ok(lookupUnifiedEntriesByRoot('ب-ل-ر').some((e) => e.englishCanonical === 'crystal'));
  });
});
